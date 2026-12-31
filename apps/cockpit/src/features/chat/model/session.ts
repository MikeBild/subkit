import type { ConversationReference, UiMessage } from "@/api/client";

export type ChatNavigation = "startNew" | "select" | "popstate" | "firstSendSaved";

export function nextSessionKey(key: number, navigation: ChatNavigation): number {
  return navigation === "firstSendSaved" ? key : key + 1;
}

export interface OptimisticMessage {
  session: number;
  text: string;
  references: ConversationReference[];
  baseline: number;
  sentAt: string;
}

type MessageAuthor = "user" | "assistant" | "system";

export function messageAuthor(role: string): MessageAuthor {
  if (role === "user") return "user";
  if (role === "system") return "system";
  return "assistant";
}

export function userMessageCount(messages: readonly Pick<UiMessage, "role">[]): number {
  return messages.filter((message) => message.role === "user").length;
}

export function optimisticVisible(
  optimistic: OptimisticMessage | null,
  session: number,
  messages: readonly Pick<UiMessage, "role">[],
): boolean {
  if (!optimistic || optimistic.session !== session) return false;
  return userMessageCount(messages) <= optimistic.baseline;
}

export function shouldRestoreComposer(
  optimistic: Pick<OptimisticMessage, "baseline">,
  messagesAfter: readonly Pick<UiMessage, "role">[],
): boolean {
  return userMessageCount(messagesAfter) <= optimistic.baseline;
}

export function conversationOpenedByFailedSend(input: {
  startedId: string | null;
  knownIds: ReadonlySet<string> | null;
  sentAt: string;
  listed: readonly { id: string; created_at: string }[];
}): string | null {
  return input.startedId;
}

export function recoverFailedSend(input: {
  activeId: string | null;
  openedId: string | null;
  optimistic: Pick<OptimisticMessage, "baseline">;
  messagesAfter: readonly Pick<UiMessage, "role">[] | null;
}): { switchTo: string | null; restoreComposer: boolean } {
  const after = input.messagesAfter ?? [];
  if (input.activeId) {
    return { switchTo: null, restoreComposer: shouldRestoreComposer(input.optimistic, after) };
  }
  if (!input.openedId) return { switchTo: null, restoreComposer: true };
  return {
    switchTo: input.openedId,
    restoreComposer: shouldRestoreComposer(input.optimistic, after),
  };
}

export function optimisticUiMessage(optimistic: OptimisticMessage): UiMessage {
  return {
    id: `optimistic-${optimistic.session}-${optimistic.baseline}`,
    role: "user",
    parts: [
      {
        type: "text",
        text: optimistic.text,
        ...(optimistic.references.length > 0 ? { references: optimistic.references } : {}),
      },
    ],
    model: null,
    created_at: optimistic.sentAt,
  };
}

export function chatHeaderTitle(input: {
  title: string | null | undefined;
  listTitle: string | null | undefined;
  failed: boolean;
  activeId: string | null;
  startedHere: boolean;
  loaded: boolean;
}): { kind: "title"; text: string } | { kind: "new" | "untitled" | "unavailable" | "loading" } {
  if (input.title) return { kind: "title", text: input.title };
  if (input.listTitle) return { kind: "title", text: input.listTitle };
  if (input.failed) return { kind: "unavailable" };
  if (!input.activeId || input.startedHere) return { kind: "new" };
  return input.loaded ? { kind: "untitled" } : { kind: "loading" };
}

export function budgetPill(
  state: "ample" | "tightening" | "critical" | null | undefined,
): "tightening" | "critical" | null {
  return state === "tightening" || state === "critical" ? state : null;
}

export interface ChatOperation {
  session: number;
  startedId: string | null;
}

export function ownsChatOperation(
  active: object | null,
  operation: ChatOperation,
  session: number,
): boolean {
  return active === operation && operation.session === session;
}

export interface SpendNotice {
  amount: number;
  threshold: number;
}

export function spendNoticeOf(event: { type: string; [key: string]: unknown }): SpendNotice | null {
  if (event.type !== "completed") return null;
  const notice = (event.usage as { spend_notice?: unknown } | undefined)?.spend_notice as
    | { run_cost_usd?: unknown; threshold_usd?: unknown }
    | undefined;
  if (typeof notice?.run_cost_usd !== "number" || typeof notice.threshold_usd !== "number")
    return null;
  return { amount: notice.run_cost_usd, threshold: notice.threshold_usd };
}
