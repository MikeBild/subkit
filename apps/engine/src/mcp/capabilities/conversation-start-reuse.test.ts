import { describe, expect, test } from "bun:test";
import { CONVERSATION_EXISTS, conversationExistsReply } from "./conversation-start-reuse.ts";

const active = {
  conversation_id: "c-active",
  title: "Change the report",
  status: "active" as const,
  updated_at: "2026-12-15T08:00:00.000Z",
};
const waiting = { ...active, conversation_id: "c-waiting", status: "awaiting_input" as const };

describe("conversationExistsReply", () => {
  test("lets a start go ahead when no conversation about the workflow is open", () => {
    expect(conversationExistsReply([])).toBeNull();
  });

  test("points to the newest open conversation and lists the others", () => {
    const reply = conversationExistsReply([active, waiting]);
    expect(reply).toMatchObject({
      code: CONVERSATION_EXISTS,
      existing_conversation_id: "c-active",
      existing_title: "Change the report",
      existing_status: "active",
      other_open_conversation_ids: ["c-waiting"],
      next_best_actions: ["conversation_append", "conversation_get"],
    });
    expect(reply?.message).toContain("conversation_append");
    expect(reply?.message).toContain("force_new: true");
    expect(reply?.message).not.toContain("waiting for an answer");
  });

  test("asks to read a conversation that waits for an answer before appending", () => {
    const reply = conversationExistsReply([waiting]);
    expect(reply?.existing_status).toBe("awaiting_input");
    expect(reply?.message).toContain(
      "waiting for an answer, so read it with conversation_get first",
    );
    expect(reply?.other_open_conversation_ids).toEqual([]);
  });
});
