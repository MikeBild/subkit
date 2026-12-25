import { describe, expect, test } from "bun:test";
import { type HandoverCard, handoverCardOf } from "@shared/device/handover-card.ts";
import { HANDOVER_LABELS } from "@shared/i18n/handover-labels.ts";
import { typedReply } from "@shared/typed-reply.ts";
import { handoverCardInput, handoverDeadline, handoverResult } from "./handover-card.ts";

const card: HandoverCard = {
  device_id: "d1",
  capability: "browser",
  reason: "Please sign in to shop.example.",
  website: "https://shop.example",
};

describe("the card input", () => {
  test("shows the reason as the question and offers three answers in the person's language", () => {
    const de = handoverCardInput(card, "de");
    expect(de.question).toBe(card.reason);
    expect(de.options).toEqual([
      { value: "handed_back", label: HANDOVER_LABELS.handed_back.de },
      { value: "continue_without", label: HANDOVER_LABELS.continue_without.de },
      { value: "stopped", label: HANDOVER_LABELS.stopped.de },
    ]);
    expect(handoverCardInput(card, "en").options).toEqual([
      { value: "handed_back", label: "Done, continue" },
      { value: "continue_without", label: "Skip this step" },
      { value: "stopped", label: "Stop" },
    ]);
    expect(handoverCardOf(de)).toEqual(card);
  });

  test("typed labels answer the card, any other text stays a message", () => {
    const question = { tool_name: "ask_user_choice", input: handoverCardInput(card, "de") };
    expect(typedReply(question, HANDOVER_LABELS.handed_back.de)).toEqual({
      kind: "answer",
      output: { value: "handed_back" },
    });
    expect(typedReply(question, "Take another shop instead")).toEqual({ kind: "message" });
  });
});

describe("the time limit", () => {
  const now = new Date("2026-12-24T10:00:00Z");

  test("a chat has none", () => expect(handoverDeadline(now, null)).toBeNull());

  test("a task run keeps five minutes to finish its answer", () => {
    expect(handoverDeadline(now, new Date("2026-12-24T11:00:00Z"))).toEqual(
      new Date("2026-12-24T10:55:00Z"),
    );
  });

  test("a task run that is nearly over keeps half of what is left", () => {
    expect(handoverDeadline(now, new Date("2026-12-24T10:04:00Z"))).toEqual(
      new Date("2026-12-24T10:02:00Z"),
    );
  });
});

describe("what the model learns", () => {
  test("only a stop is reported as a stop", () => {
    expect(handoverResult(card, "stopped")).toMatchObject({ error_code: "device_stopped" });
    for (const outcome of ["handed_back", "continue_without", "answered"] as const)
      expect(handoverResult(card, outcome)).not.toHaveProperty("error_code");
  });

  test("after a handover it looks at the page before it goes on", () => {
    expect(handoverResult(card, "handed_back")).toMatchObject({ outcome: "handed_back" });
    expect(String(handoverResult(card, "handed_back").hint)).toContain("new snapshot");
    expect(String(handoverResult(card, "answered").hint)).toContain("new snapshot");
  });
});
