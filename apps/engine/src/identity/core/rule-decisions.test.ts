import { describe, expect, test } from "bun:test";
import { heldRuleId, ruleDecisionCounts } from "./rule-decisions.ts";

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

describe("AC-3: counts per row", () => {
  test("folds grouped rows into held and allowed per rule", () => {
    expect(
      ruleDecisionCounts([
        { rule_id: "http|c1|*", outcome: "held", count: 1 },
        { rule_id: "http|c1|*", outcome: "allowed", count: 2 },
        { rule_id: "egress|workspace|*|*", outcome: "allowed", count: 3 },
      ]),
    ).toEqual({
      "http|c1|*": { held: 1, allowed: 2 },
      "egress|workspace|*|*": { held: 0, allowed: 3 },
    });
  });

  test("ignores unknown outcomes and adds repeated groups", () => {
    expect(
      ruleDecisionCounts([
        { rule_id: "r", outcome: "held", count: 1 },
        { rule_id: "r", outcome: "held", count: 4 },
        { rule_id: "r", outcome: "other", count: 9 },
      ]),
    ).toEqual({ r: { held: 5, allowed: 0 } });
  });
});
