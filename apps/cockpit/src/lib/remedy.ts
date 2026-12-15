import {
  attentionHref,
  chatNewHref,
  connectorHref,
  conversationContinueHref,
  workflowAutomationHref,
} from "@/app/links";
import { failureRemedy } from "@/lib/failure-remedy";
import type { TranslationKey } from "@/lib/i18n";

export type RemedyKind =
  | "review_repair"
  | "grant"
  | "sign_in"
  | "reconnect"
  | "check_auth"
  | "retry"
  | "chat"
  | "admin"
  | "new_conversation";

export const REMEDY_LABEL = {
  review_repair: "remedy.reviewRepair",
  grant: "remedy.grant",
  sign_in: "remedy.reauth",
  reconnect: "remedy.reconnect",
  check_auth: "remedy.checkAuth",
  retry: "remedy.retry",
  chat: "remedy.chat",
  admin: "remedy.admin",
  new_conversation: "chat.new",
} as const satisfies Record<RemedyKind, TranslationKey>;

export interface Remedy {
  kind: RemedyKind;
  labelKey: TranslationKey;
  href: string;
  newChatHref?: string;
}

export interface RemedyInput {
  workflowId?: string | null;
  executionId?: string | null;
  patch?: { id: string } | null;
  authState?: {
    connectorId: string;
    state: "expired" | "credentials_missing" | string;
    section?: "credentials";
  } | null;
  held?: boolean;
  causeClass?: string | null;
  canRun: boolean;
  canChat: boolean;
  prompt?: string | null;
  openConversationId?: string | null;
}

export function remedyFor(input: RemedyInput): Remedy | null {
  if (input.patch) {
    return {
      kind: "review_repair",
      labelKey: REMEDY_LABEL.review_repair,
      href: input.workflowId
        ? attentionHref({ review: `workflow:${input.workflowId}` })
        : attentionHref(),
    };
  }
  if (input.held && input.workflowId) {
    return {
      kind: "grant",
      labelKey: REMEDY_LABEL.grant,
      href: workflowAutomationHref(input.workflowId),
    };
  }
  if (input.authState) {
    const expired =
      input.authState.state === "expired" || input.authState.state === "credentials_missing";
    const card = input.authState.section === "credentials";
    return {
      kind: expired ? "reconnect" : "check_auth",
      labelKey: expired
        ? card
          ? REMEDY_LABEL.reconnect
          : "remedy.reauth"
        : REMEDY_LABEL.check_auth,
      href: `${connectorHref(input.authState.connectorId)}${card ? "#connector-credentials" : ""}`,
    };
  }
  if (
    input.canRun &&
    input.executionId &&
    failureRemedy({ causeClass: input.causeClass ?? null, code: null, status: null }) === "retry"
  ) {
    return { kind: "retry", labelKey: REMEDY_LABEL.retry, href: "" };
  }
  if (input.canChat) {
    const newChatHref = chatNewHref({
      prompt: input.prompt ?? null,
      workflowId: input.workflowId ?? null,
      executionId: input.executionId ?? null,
      references: [
        ...(input.workflowId ? [{ type: "workflow" as const, id: input.workflowId }] : []),
        ...(input.executionId ? [{ type: "execution" as const, id: input.executionId }] : []),
      ],
    });
    return input.openConversationId
      ? {
          kind: "chat",
          labelKey: REMEDY_LABEL.chat,
          href: conversationContinueHref(input.openConversationId, input.prompt ?? null),
          newChatHref,
        }
      : { kind: "chat", labelKey: REMEDY_LABEL.chat, href: newChatHref };
  }
  return null;
}

const MODEL_LIMIT_CODES: ReadonlySet<string> = new Set(["llm_context_too_large"]);

export function modelLimitExhausted(code: string | null | undefined): boolean {
  return code ? MODEL_LIMIT_CODES.has(code) : false;
}

export function reportsFault(code: string | null | undefined): boolean {
  return !modelLimitExhausted(code);
}

export function expectedFailureRemedy(code: string | null | undefined): Remedy | null {
  if (!modelLimitExhausted(code)) return null;
  return {
    kind: "new_conversation",
    labelKey: REMEDY_LABEL.new_conversation,
    href: chatNewHref(),
  };
}
