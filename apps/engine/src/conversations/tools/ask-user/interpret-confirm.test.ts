import { describe, expect, test } from "bun:test";
import { AuditAction } from "../../../audit/index.ts";
import { elicitationDecidedAction } from "../../elicitation-log.ts";
import { confirmTransitionState } from "./interpret-confirm.ts";

describe("the transcript and the audit log tell the same story for a confirmation", () => {
  test("a cancelled card with no output is declined, not “allowed once”", () => {
    expect(elicitationDecidedAction("cancelled", "ask_user_confirm", null)).toBe(
      AuditAction.APPROVAL_REJECTED,
    );
    expect(confirmTransitionState("cancelled", null)).toBe("declined");
    expect(confirmTransitionState("cancelled", {})).toBe("declined");
  });

  test("an answered card follows its output", () => {
    expect(confirmTransitionState("resolved", { confirmed: true })).toBe("confirmed");
    expect(confirmTransitionState("resolved", { confirmed: false })).toBe("declined");
    expect(confirmTransitionState("resolved", { tested: true })).toBe("tested");
    expect(confirmTransitionState("resolved", { partial: true })).toBe("partial");
  });

  test("every status/output pair maps to the matching audit action", () => {
    for (const [status, output] of [
      ["resolved", { confirmed: true }],
      ["resolved", { confirmed: false }],
      ["resolved", {}],
      ["cancelled", null],
      ["cancelled", { confirmed: true }],
    ] as const) {
      const audit = elicitationDecidedAction(status, "ask_user_confirm", output);
      const state = confirmTransitionState(status, output);
      expect(state === "declined").toBe(audit === AuditAction.APPROVAL_REJECTED);
    }
  });
});
