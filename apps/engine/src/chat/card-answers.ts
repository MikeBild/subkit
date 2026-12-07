import { AuditAction, auditAwait } from "../audit/index.ts";
import {
  type CardActRequest,
  ConversationNotFoundError,
  currentCard,
  ElicitationActorMismatchError,
  ElicitationAlreadyResolvedError,
  ElicitationNotFoundError,
  ElicitationValidationError,
  startCardAct,
} from "../conversations/public/elicitation.ts";
import type { RunLoopResult } from "../conversations/types.ts";
import type { Db } from "../db/index.ts";
import { isNoSuchTool } from "../llm/index.ts";
import { errorFields, logger } from "../logging/index.ts";
import { cardOptions, decodeAnswer } from "./adapters/chat-sdk/cards.ts";
import { FORM_SUBMIT_ACTION_ID } from "./adapters/chat-sdk/gateway.ts";
import { CHANNEL_NOTICES, type ChannelNotices, type CommandStyle } from "./i18n/channel-notices.ts";
import { cardByRef } from "./persistence/card-messages.ts";
import { resolveChatPrincipal } from "./principal.ts";
import type { ChatInteractionAction } from "./types.ts";

export interface CardAnswerCopy {
  readonly notices: ChannelNotices;
  readonly style: CommandStyle;
}

const DEFAULT_COPY: CardAnswerCopy = { notices: CHANNEL_NOTICES.en, style: "bare" };

export type ChatElicitErrorClass =
  | { kind: "actor_mismatch"; audit_reason: "actor_not_owner"; user_text: string }
  | {
      kind: "validation";
      user_text: string;
      field_errors: Array<{ name: string; message: string }>;
    }
  | { kind: "already_resolved" }
  | {
      kind: "not_found";
      audit_reason: "conversation_not_found_for_actor" | "elicitation_not_found";
    }
  | { kind: "surface_unsupported"; user_text: string; tool_name: string }
  | { kind: "rethrow" };

export function classifyChatElicitError(
  err: unknown,
  copy: CardAnswerCopy = DEFAULT_COPY,
): ChatElicitErrorClass {
  const { notices, style } = copy;
  if (isNoSuchTool(err))
    return {
      kind: "surface_unsupported",
      tool_name: err.toolName,
      user_text: notices.surfaceUnsupported,
    };
  if (err instanceof ElicitationActorMismatchError)
    return {
      kind: "actor_mismatch",
      audit_reason: "actor_not_owner",
      user_text: notices.notYours(style),
    };
  if (err instanceof ElicitationValidationError) {
    const detail = err.field_errors.map((e) => `${e.name}: ${e.message}`).join("; ");
    return {
      kind: "validation",
      field_errors: err.field_errors,
      user_text: notices.answerInvalid(detail),
    };
  }
  if (err instanceof ElicitationAlreadyResolvedError) return { kind: "already_resolved" };
  if (err instanceof ConversationNotFoundError)
    return { kind: "not_found", audit_reason: "conversation_not_found_for_actor" };
  if (err instanceof ElicitationNotFoundError)
    return { kind: "not_found", audit_reason: "elicitation_not_found" };
  return { kind: "rethrow" };
}

export interface CardAnswer {
  readonly tenant_id: string;
  readonly user_id: string;
  readonly conversation_id: string;
  readonly card_id: string;
  readonly request: CardActRequest;
}

export type CardAnswerOutcome =
  | { readonly kind: "answered"; readonly result: RunLoopResult }
  | { readonly kind: "settled" }
  | { readonly kind: "refused" };

async function tell(notify: (text: string) => Promise<unknown>, text: string, tenant_id: string) {
  try {
    await notify(text);
  } catch (error) {
    logger.warn({
      module: "chat",
      action: "interaction.notify_failed",
      msg: "could not tell the user why the answer was not applied",
      tenant_id,
      ...errorFields(error),
    });
  }
}

export async function answerCard(
  db: Db,
  answer: CardAnswer,
  notify: (text: string) => Promise<unknown>,
  copy: CardAnswerCopy = DEFAULT_COPY,
): Promise<CardAnswerOutcome> {
  const { tenant_id, user_id, conversation_id, card_id } = answer;
  try {
    const principal = await resolveChatPrincipal(db, tenant_id, user_id);
    const start = await startCardAct(db, {
      ref: { tenant_id, conversation_id, card_id },
      principal,
      request: answer.request,
      surface: "chat",
    });
    if (start.kind === "settled") return { kind: "settled" };
    const run = await start.run();
    return run.kind === "acted"
      ? { kind: "answered", result: run.outcome.result }
      : { kind: "settled" };
  } catch (error) {
    const classified = classifyChatElicitError(error, copy);
    switch (classified.kind) {
      case "rethrow":
        throw error;
      case "already_resolved":
        return { kind: "settled" };
      case "validation":
      case "surface_unsupported":
        await tell(notify, classified.user_text, tenant_id);
        return { kind: "refused" };
      case "actor_mismatch":
      case "not_found":
        if (classified.kind === "actor_mismatch")
          await tell(notify, classified.user_text, tenant_id);
        await auditAwait(
          {
            tenant_id,
            actor_type: "user",
            actor_id: user_id,
            action: AuditAction.CHAT_MESSAGE_DENIED,
            resource_type: "conversation_elicitation",
            resource_id: card_id,
            result: "denied",
            reason: classified.audit_reason,
            metadata: { conversation_id, action: answer.request.action },
          },
          db,
        );
        return { kind: "refused" };
    }
  }
}

export interface ChannelCardContext {
  readonly db: Db;
  readonly tenant_id: string;
  readonly workspace_row_id: string;
}

export interface DecodedCardAnswer {
  readonly conversation_id: string;
  readonly card_id: string;
  readonly request: CardActRequest;
}

export async function decodeCardInteraction(
  ctx: ChannelCardContext,
  interaction: ChatInteractionAction,
): Promise<DecodedCardAnswer | null> {
  const lookup = (ref: string) =>
    cardByRef(ctx.db, { tenant_id: ctx.tenant_id, workspace_row_id: ctx.workspace_row_id, ref });
  const options = async (ref: string) => {
    const found = await lookup(ref);
    if (!found) return [];
    const card = await currentCard(ctx.db, {
      tenant_id: ctx.tenant_id,
      conversation_id: found.conversation_id,
      card_id: found.card_id,
    });
    return card ? cardOptions(card) : [];
  };
  const decoded =
    interaction.action_id === FORM_SUBMIT_ACTION_ID && interaction.value
      ? {
          kind: "act" as const,
          ref: interaction.value,
          action: "answer" as const,
          output: interaction.form_values ?? {},
        }
      : await decodeAnswer(interaction.action_id, interaction.value, options);
  if (decoded.kind !== "act") return null;
  const found = await lookup(decoded.ref);
  if (!found) return null;
  return {
    conversation_id: found.conversation_id,
    card_id: found.card_id,
    request: { action: decoded.action, ...(decoded.output ? { output: decoded.output } : {}) },
  };
}
