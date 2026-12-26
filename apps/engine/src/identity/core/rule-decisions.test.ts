import { describe, expect, test } from "bun:test";
import { ruleDecisionCounts } from "./rule-decisions.ts";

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
