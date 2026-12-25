import { describe, expect, test } from "bun:test";
import { localConfirmationOf } from "./confirmation.ts";
import { handoverCardOf, handoverChoiceOf } from "./handover-card.ts";

const handover = {
  device_id: "d1",
  capability: "browser",
  reason: "Sign in to shop.example",
  website: "https://shop.example",
};

describe("the card of a waiting handover", () => {
  test("is read only from an input of its own kind", () => {
    expect(handoverCardOf({ kind: "device_handover", question: "x", handover })).toEqual({
      ...handover,
      capability: "browser",
    });
    expect(handoverCardOf({ kind: "local_confirmation", handover })).toBeNull();
    expect(handoverCardOf({ kind: "device_handover" })).toBeNull();
    expect(handoverCardOf(null)).toBeNull();
  });

  test("is never taken for the confirmation of a local step", () => {
    expect(localConfirmationOf({ kind: "device_handover", handover })).toBeNull();
  });

  test("knows the three answers a person can give on it", () => {
    expect(handoverChoiceOf({ value: "handed_back" })).toBe("handed_back");
    expect(handoverChoiceOf({ value: "continue_without" })).toBe("continue_without");
    expect(handoverChoiceOf({ value: "stopped" })).toBe("stopped");
    expect(handoverChoiceOf({ value: "answered" })).toBeNull();
    expect(handoverChoiceOf(null)).toBeNull();
  });
});
