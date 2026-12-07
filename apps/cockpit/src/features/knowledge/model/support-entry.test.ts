import { expect, test } from "bun:test";
import { supportConversationOf } from "./knowledge";

const id = "0b6f3a0e-5f0c-4b8f-9a33-3e4c2d1f0a11";

test("a support request links back to the conversation it came from", () => {
  const body = `Saving fails\n\n## Context\n- conversation_id: ${id}\n- turn_id: x`;
  expect(supportConversationOf({ category: "support", body })).toBe(id);
  expect(supportConversationOf({ category: "feedback", body })).toBeNull();
  expect(supportConversationOf({ category: "support", body: "no context" })).toBeNull();
});
