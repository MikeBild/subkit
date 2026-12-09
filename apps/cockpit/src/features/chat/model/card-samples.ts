import type { ServerCard } from "./card-flow";

export const CARD_TIME = "2026-12-05T10:00:00.000Z";

export function serverCard(patch: Partial<ServerCard> = {}): ServerCard {
  return {
    id: "card-1",
    conversation_id: "conversation-1",
    kind: "confirm",
    state: "open",
    question: "Save?",
    summary: null,
    tool_name: "ask_user_confirm",
    tool_call_id: "call-1",
    elicitation_id: "card-1",
    parent_message_id: null,
    input: null,
    payload: {},
    action: null,
    answer: null,
    reason: null,
    superseded_by: null,
    acting: false,
    expires_at: null,
    resolved_at: null,
    created_at: CARD_TIME,
    updated_at: CARD_TIME,
    ...patch,
  };
}

export const later = (minutes: number) =>
  new Date(Date.parse(CARD_TIME) + minutes * 60_000).toISOString();
