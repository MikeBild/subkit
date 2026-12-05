import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { logger } from "../../logging/index.ts";
import {
  elicitationDecidedAction,
  elicitationRequestedAction,
  logElicitationDecided,
  logElicitationRequested,
} from "../elicitation-log.ts";

const spies: Array<{ mockRestore: () => void }> = [];

afterEach(() => {
  for (const spy of spies.splice(0)) spy.mockRestore();
});

function captureActions(level: "info" | "warn"): () => Array<string | undefined> {
  const spy = spyOn(logger, level);
  spies.push(spy);
  return () => spy.mock.calls.map((call) => (call[0] as { action?: string }).action);
}

describe("elicitation log actions follow the audit mapping", () => {
  test("only ask_user_confirm logs as an approval request", () => {
    expect(elicitationRequestedAction("ask_user_confirm")).toBe("approval.requested");
    for (const tool of ["ask_user_multi", "ask_user_choice", "ask_user_text", "ask_user_form"]) {
      expect(elicitationRequestedAction(tool)).toBe("elicitation.requested");
    }
  });

  test("questions log as answered, cancelled or expired; confirmations as approved or rejected", () => {
    expect(elicitationDecidedAction("resolved", "ask_user_multi", { values: ["a"] })).toBe(
      "elicitation.answered",
    );
    expect(elicitationDecidedAction("cancelled", "ask_user_multi", null)).toBe(
      "elicitation.cancelled",
    );
    expect(elicitationDecidedAction("timeout", "ask_user_text", null)).toBe("elicitation.expired");
    expect(elicitationDecidedAction("resolved", "ask_user_confirm", { confirmed: true })).toBe(
      "approval.approved",
    );
    expect(elicitationDecidedAction("resolved", "ask_user_confirm", { confirmed: false })).toBe(
      "approval.rejected",
    );
  });

  test("an ask_user_multi request and answer never log approval actions", () => {
    const info = captureActions("info");
    const warn = captureActions("warn");
    logElicitationRequested("ask_user_multi", { approval_id: "e1" });
    logElicitationDecided("resolved", "ask_user_multi", { values: ["a"] }, { approval_id: "e1" });
    expect(info()).toEqual(["elicitation.requested", "elicitation.answered"]);
    expect(warn()).toEqual([]);
  });

  test("a declined confirmation still logs approval.rejected as a warning", () => {
    const warn = captureActions("warn");
    logElicitationDecided("resolved", "ask_user_confirm", { confirmed: false }, {});
    expect(warn()).toEqual(["approval.rejected"]);
  });
});
