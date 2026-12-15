import type { Conversation } from "@/api/client";
import { conversationHref } from "@/app/links";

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
  subject: { workflowId: string; userId: string },
): T | null {
  return (
    items.find(
      (conversation) =>
        isOpenConversation(conversation.status) &&
        conversation.owner_id === subject.userId &&
        conversation.target_workflow_id === subject.workflowId &&
        !conversation.hidden,
    ) ?? null
  );
}

export function chatEntry(openId: string | null | undefined, newChatHref: string): ChatEntry {
  return openId
    ? { href: conversationHref(openId), newChatHref }
    : { href: newChatHref, newChatHref: null };
}
