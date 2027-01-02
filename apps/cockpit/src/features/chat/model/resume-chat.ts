import type { Conversation } from "@/api/client";
import { conversationContinueHref, promptOfChatHref } from "@/app/links";
import type { ConversationSelection } from "./selection";

const OPEN_STATUSES: ReadonlySet<string> = new Set(["active", "awaiting_input"]);

type Candidate = Pick<Conversation, "id" | "status" | "owner_id" | "target_workflow_id" | "hidden">;

export interface ChatEntry {
  href: string;
  newChatHref: string | null;
}

export function isOpenConversation(status: string): boolean {
  return OPEN_STATUSES.has(status);
}

export function openConversationFor<T extends Candidate>(
  items: readonly T[],
  subject: { workflowId: string; userId: string; awaiting?: boolean },
): T | null {
  return (
    items.find(
      (conversation) =>
        (subject.awaiting
          ? conversation.status === "awaiting_input"
          : isOpenConversation(conversation.status)) &&
        conversation.owner_id === subject.userId &&
        conversation.target_workflow_id === subject.workflowId &&
        !conversation.hidden,
    ) ?? null
  );
}

export function chatEntry(openId: string | null | undefined, newChatHref: string): ChatEntry {
  return openId
    ? { href: conversationContinueHref(openId, promptOfChatHref(newChatHref)), newChatHref }
    : { href: newChatHref, newChatHref: null };
}

export interface DraftSeed {
  conversationId: string;
  text: string;
}

export function draftSeedFor(selection: ConversationSelection, draft: string): DraftSeed | null {
  const text = draft.trim();
  return selection.kind === "existing" && text ? { conversationId: selection.id, text } : null;
}

export function draftFor(selection: ConversationSelection, seed: DraftSeed | null): string {
  return seed && selection.kind === "existing" && selection.id === seed.conversationId
    ? seed.text
    : "";
}
