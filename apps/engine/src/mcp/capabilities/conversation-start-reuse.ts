import type { OpenConversation } from "../../conversations/public/tool-contract.ts";

export const CONVERSATION_EXISTS = "conversation_exists";

export interface ConversationExistsReply {
  code: typeof CONVERSATION_EXISTS;
  message: string;
  existing_conversation_id: string;
  existing_title: string | null;
  existing_status: OpenConversation["status"];
  other_open_conversation_ids: string[];
  next_best_actions: ["conversation_append", "conversation_get"];
}

export function conversationExistsReply(open: OpenConversation[]): ConversationExistsReply | null {
  const [existing, ...others] = open;
  if (!existing) return null;
  const waiting = existing.status === "awaiting_input";
  return {
    code: CONVERSATION_EXISTS,
    message: `Not started: you already have an open conversation about this workflow (${existing.conversation_id}). Continue it with conversation_append so its context, draft and decisions carry over${waiting ? "; it is waiting for an answer, so read it with conversation_get first" : ""}. Pass force_new: true only when the user explicitly asks for a separate conversation.`,
    existing_conversation_id: existing.conversation_id,
    existing_title: existing.title,
    existing_status: existing.status,
    other_open_conversation_ids: others.map((row) => row.conversation_id),
    next_best_actions: ["conversation_append", "conversation_get"],
  };
}
