import { describe, expect, test } from "bun:test";
import { heldRuleId } from "./rule-decision.ts";

const reason = (r: { class: string; rule_id: string }) => ({
  scope: "workspace" as const,
  change_url: `/cockpit/settings?area=rules&rule_id=${encodeURIComponent(r.rule_id)}`,
  ...r,
});

describe("AC-3: which hold a workspace rule decided", () => {
  test("egress, read and write holds name their deciding row", () => {
    expect(heldRuleId(reason({ class: "egress", rule_id: "egress|workspace|*|*" }))).toBe(
      "egress|workspace|*|*",
    );
    expect(heldRuleId(reason({ class: "read", rule_id: "http|c1|*" }))).toBe("http|c1|*");
    expect(heldRuleId(reason({ class: "write", rule_id: "http|c1|POST /x" }))).toBe(
      "http|c1|POST /x",
    );
  });

  test("built-in guards, approval classes and missing reasons decide no row", () => {
    expect(heldRuleId(undefined)).toBeNull();
    expect(heldRuleId(reason({ class: "guard", rule_id: "write_gate" }))).toBeNull();
    expect(
      heldRuleId(reason({ class: "approval_class", rule_id: "approvals.classes.mail" })),
    ).toBeNull();
    expect(heldRuleId(reason({ class: "read", rule_id: "" }))).toBeNull();
  });
});
