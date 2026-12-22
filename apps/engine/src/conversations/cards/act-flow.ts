import type { ResolvedPrincipal } from "../../auth/index.ts";
import type { Db } from "../../db/index.ts";
import { humanChatAnswer } from "../answer-actor.ts";
import { ElicitationAlreadyResolvedError } from "../errors.ts";
import type { ConversationSurface } from "../lifecycle-view.ts";
import { respondElicitation } from "../service/elicit.ts";
import { assertConversationWriter } from "../service/task-run-access.ts";
import { deviceConfirmationPort } from "../tools/device-tools/port.ts";
import { withConversationTurnLock } from "../turn-lock.ts";
import { acquireConversationTurn, releaseConversationTurn } from "../turns.ts";
import type { TurnEvent } from "../types.ts";
import {
  type CardRef,
  currentCard,
  type PreparedCardAct,
  prepareCardAct,
  releaseCardAct,
  settleCardAct,
} from "./act.ts";
import type { CardAction } from "./model.ts";
import type { CardView } from "./persistence/store.ts";
import { sendSupportCard } from "./support.ts";

export interface CardActRequest {
  readonly action: CardAction;
  readonly output?: Record<string, unknown> | undefined;
  readonly reason?: string | undefined;
}

export type CardActSurface = "http" | "chat";

export interface CardActInput {
  readonly ref: CardRef;
  readonly principal: ResolvedPrincipal;
  readonly request: CardActRequest;
  readonly surface: CardActSurface;
  readonly turn_surface?: Exclude<ConversationSurface, "api"> | undefined;
  readonly locale?: "de" | "en" | undefined;
}

type Outcome = Awaited<ReturnType<typeof respondElicitation>>;

export type CardActRun =
  | { readonly kind: "acted"; readonly card: CardView; readonly outcome: Outcome }
  | { readonly kind: "settled"; readonly prepared: PreparedCardAct };

export type CardActStart =
  | { readonly kind: "settled"; readonly prepared: Exclude<PreparedCardAct, { kind: "claimed" }> }
  | {
      readonly kind: "ready";
      readonly run: (onEvent?: (event: TurnEvent) => void) => Promise<CardActRun>;
    };

export type CardSettledListener = (db: Db, tenant_id: string, card: CardView) => Promise<void>;

const listeners = new Set<CardSettledListener>();

export function onCardSettled(listener: CardSettledListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export async function announceCardSettled(
  db: Db,
  tenant_id: string,
  card: CardView,
): Promise<void> {
  await Promise.allSettled([...listeners].map((listener) => listener(db, tenant_id, card)));
}

async function unsupported(db: Db, ref: CardRef): Promise<CardActStart> {
  await releaseCardAct(db, ref);
  const card = await currentCard(db, ref);
  return card
    ? { kind: "settled", prepared: { kind: "unsupported", card } }
    : { kind: "settled", prepared: { kind: "not_found" } };
}

export async function startCardAct(db: Db, input: CardActInput): Promise<CardActStart> {
  const { ref, principal, request, surface } = input;
  const chat = surface === "chat";
  await assertConversationWriter(db, {
    tenant_id: ref.tenant_id,
    conversation_id: ref.conversation_id,
    actor_id: principal.id,
    principal,
    ...(chat ? { write_via: "chat_thread" as const } : {}),
  });
  const actRequest = {
    action: request.action,
    ...(request.output ? { output: request.output } : {}),
  };
  const prepared = await prepareCardAct(db, ref, actRequest);
  if (prepared.kind !== "claimed") return { kind: "settled", prepared };
  const elicitationId = prepared.record.card.elicitation_id;
  if (!elicitationId) return unsupported(db, ref);
  let output: unknown = request.output ?? null;
  if (request.action === "send") {
    try {
      output = await sendSupportCard(db, { ...ref, principal, edits: request.output });
    } catch (error) {
      await releaseCardAct(db, ref);
      throw error;
    }
  }
  let turnAbortCtrl: AbortController;
  try {
    turnAbortCtrl = await acquireConversationTurn(ref.tenant_id, ref.conversation_id, db);
  } catch (error) {
    await releaseCardAct(db, ref);
    throw error;
  }
  const cancelled = request.action === "cancel" || request.action === "dismiss";
  const params = {
    local_confirmations: deviceConfirmationPort(db),
    tenant_id: ref.tenant_id,
    conversation_id: ref.conversation_id,
    elicitation_id: elicitationId,
    actor_id: principal.id,
    principal,
    answer_actor: humanChatAnswer(principal),
    output: cancelled ? null : output,
    turn_abort_ctrl: turnAbortCtrl,
    ...(input.locale ? { locale: input.locale } : {}),
    ...(request.reason ? { reason: request.reason } : {}),
    ...(cancelled ? { resolution_status: "cancelled" as const } : {}),
    ...(chat
      ? { write_via: "chat_thread" as const, require_same_actor: true, surface: "chat" as const }
      : input.turn_surface
        ? { surface: input.turn_surface }
        : {}),
  };
  return {
    kind: "ready",
    run: async (onEvent) => {
      try {
        const respond = () => respondElicitation(onEvent ? { ...params, onEvent } : params, db);
        const outcome = chat
          ? await withConversationTurnLock(ref.tenant_id, ref.conversation_id, respond)
          : await respond();
        const card = await currentCard(db, ref);
        if (!card) return { kind: "settled", prepared: { kind: "not_found" } };
        await announceCardSettled(db, ref.tenant_id, card);
        return { kind: "acted", card, outcome };
      } catch (error) {
        if (error instanceof ElicitationAlreadyResolvedError)
          return { kind: "settled", prepared: await settleCardAct(db, ref, actRequest) };
        await releaseCardAct(db, ref);
        throw error;
      } finally {
        await releaseConversationTurn(ref.tenant_id, ref.conversation_id, turnAbortCtrl);
      }
    },
  };
}
