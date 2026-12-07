import { describe, expect, test } from "bun:test";
import {
  actionsFor,
  type CardSnapshot,
  cardQuestion,
  closedCode,
  decideAct,
  SUPPORT_STATUSES,
  supportStatusAfter,
} from "./model.ts";

const NOW = new Date("2026-12-05T10:00:00.000Z");

function card(over: Partial<CardSnapshot> = {}): CardSnapshot {
  return {
    kind: "confirm",
    state: "open",
    action: null,
    answer: null,
    acting_since: null,
    expires_at: null,
    elicitation_id: "e1",
    elicitation_status: "pending",
    elicitation_output: null,
    ...over,
  };
}

describe("decideAct", () => {
  test("an open card claims the action", () => {
    expect(decideAct(card(), { action: "answer", output: { decision: "confirm" } }, NOW)).toEqual({
      kind: "claim",
    });
  });

  test("the same action on a fulfilled card replays instead of acting twice", () => {
    const fulfilled = card({
      state: "fulfilled",
      action: "answer",
      answer: { decision: "confirm" },
    });
    expect(
      decideAct(fulfilled, { action: "answer", output: { decision: "confirm" } }, NOW),
    ).toEqual({ kind: "replay" });
  });

  test("an answer given elsewhere still replays when it matches the stored decision", () => {
    const answeredByText = card({
      state: "fulfilled",
      elicitation_status: "resolved",
      elicitation_output: { value: "Bericht" },
    });
    expect(
      decideAct(answeredByText, { action: "answer", output: { value: "Bericht" } }, NOW),
    ).toEqual({ kind: "replay" });
  });

  test("a different answer on a closed card is refused with the card state", () => {
    const fulfilled = card({
      state: "fulfilled",
      action: "answer",
      answer: { decision: "confirm" },
    });
    expect(
      decideAct(fulfilled, { action: "answer", output: { decision: "decline" } }, NOW),
    ).toEqual({
      kind: "closed",
      state: "fulfilled",
    });
  });

  test("a superseded card never accepts a click", () => {
    expect(decideAct(card({ state: "superseded" }), { action: "answer", output: {} }, NOW)).toEqual(
      {
        kind: "closed",
        state: "superseded",
      },
    );
  });

  test("a second click while the first is still running replays the running action", () => {
    const acting = card({
      action: "answer",
      answer: { decision: "confirm" },
      acting_since: new Date(NOW.getTime() - 1_000),
    });
    expect(decideAct(acting, { action: "answer", output: { decision: "confirm" } }, NOW)).toEqual({
      kind: "replay",
    });
    expect(decideAct(acting, { action: "cancel" }, NOW)).toEqual({ kind: "busy" });
  });

  test("a stale claim is taken over", () => {
    const stale = card({
      action: "answer",
      answer: { decision: "confirm" },
      acting_since: new Date(NOW.getTime() - 10 * 60_000),
    });
    expect(decideAct(stale, { action: "cancel" }, NOW)).toEqual({ kind: "claim" });
  });

  test("an open card past its deadline expires on the click", () => {
    const due = card({
      elicitation_id: null,
      kind: "support",
      expires_at: new Date(NOW.getTime() - 1),
    });
    expect(decideAct(due, { action: "dismiss" }, NOW)).toEqual({ kind: "expire" });
  });

  test("an action the card does not offer is refused", () => {
    expect(decideAct(card(), { action: "send" }, NOW)).toEqual({ kind: "unsupported" });
    expect(
      decideAct(card({ kind: "status", elicitation_id: null }), { action: "answer" }, NOW),
    ).toEqual({ kind: "unsupported" });
  });
});

describe("card vocabulary", () => {
  test("every kind offers a way out", () => {
    for (const kind of ["confirm", "choice", "multi", "text", "form", "support"] as const)
      expect(actionsFor(kind).some((a) => a === "cancel" || a === "dismiss")).toBe(true);
    expect(actionsFor("support")).toEqual(["send", "dismiss"]);
    expect(actionsFor("status")).toEqual([]);
    expect(actionsFor("result")).toEqual([]);
  });

  test("closed states map to their error code", () => {
    expect(closedCode("superseded")).toBe("card_superseded");
    expect(closedCode("expired")).toBe("card_expired");
    expect(closedCode("cancelled")).toBe("card_cancelled");
    expect(closedCode("fulfilled")).toBe("card_already_answered");
  });

  test("the question falls back to the summary so every pause renders a card", () => {
    expect(cardQuestion({ question: "Keep it?" }, "Review")).toBe("Keep it?");
    expect(cardQuestion({ question: "  " }, "Review result of x")).toBe("Review result of x");
    expect(cardQuestion(null, "Review")).toBe("Review");
  });

  test("support status only moves forward", () => {
    expect(SUPPORT_STATUSES).toEqual(["sent", "in_progress", "answered"]);
    expect(supportStatusAfter("sent", "in_progress")).toBe("in_progress");
    expect(supportStatusAfter("in_progress", "answered")).toBe("answered");
    expect(supportStatusAfter("answered", "in_progress")).toBe("answered");
  });

  test("a repeated send replays even though the card stored the sent receipt", () => {
    const sent = card({
      kind: "support",
      state: "fulfilled",
      action: "send",
      answer: null,
      elicitation_status: "resolved",
      elicitation_output: { confirmed: true, report_id: "r1" },
    });
    expect(decideAct(sent, { action: "send" }, NOW)).toEqual({ kind: "replay" });
  });
});
