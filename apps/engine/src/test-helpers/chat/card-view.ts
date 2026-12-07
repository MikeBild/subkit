import type { CardView } from "../../conversations/public/elicitation.ts";

export function cardView(overrides: Partial<CardView> & Pick<CardView, "kind">): CardView {
  return {
    id: "00000000-0000-4000-8000-0000000000a1",
    conversation_id: "00000000-0000-4000-8000-0000000000c1",
    state: "open",
    question: "Send the weekly report?",
    summary: null,
    tool_name: null,
    tool_call_id: null,
    elicitation_id: null,
    parent_message_id: null,
    input: {},
    payload: {},
    action: null,
    answer: null,
    reason: null,
    superseded_by: null,
    acting: false,
    expires_at: null,
    resolved_at: null,
    created_at: "2026-12-01T10:00:00.000Z",
    updated_at: "2026-12-01T10:00:00.000Z",
    ...overrides,
  };
}
