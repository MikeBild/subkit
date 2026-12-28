import { describe, expect, test } from "bun:test";
import {
  type ApprovalChange,
  classChanges,
  openProposalsByRule,
  ruleRowChanges,
  summarizeApprovalChange,
} from "./approval-change.ts";
import type { ApprovalRule } from "./approval-rule-match.ts";

const C = "11111111-1111-4111-8111-111111111111";
const rule = (r: Partial<ApprovalRule> & Pick<ApprovalRule, "mode">): ApprovalRule => ({
  area: "workspace",
  connector_id: null,
  operation: null,
  ...r,
});

describe("AC-3/AC-4: a proposal reads as old mode → new mode per row", () => {
  test("changed, added and removed rows; unchanged rows are left out", () => {
    const before = [
      rule({ area: "http", connector_id: C, mode: "ask" }),
      rule({ mode: "ask" }),
      rule({ class: "egress", mode: "ask" }),
    ];
    const after = [
      rule({ area: "http", connector_id: C, mode: "allow" }),
      rule({ mode: "ask" }),
      rule({ area: "http", connector_id: C, operation: "POST https://a.example/x", mode: "ask" }),
    ];
    expect(ruleRowChanges(before, after)).toEqual([
      expect.objectContaining({ class: "operational", connector_id: C, from: "ask", to: "allow" }),
      expect.objectContaining({ class: "egress", area: "workspace", from: "ask", to: "default" }),
      expect.objectContaining({
        operation: "POST https://a.example/x",
        from: "default",
        to: "ask",
      }),
    ]);
  });

  test("the summary names targets in plain words", () => {
    const before = [rule({ area: "http", connector_id: C, mode: "allow" })];
    const after = [rule({ area: "http", connector_id: C, mode: "ask" })];
    const summary = summarizeApprovalChange(
      {
        kind: "rules",
        base_revision: 1,
        rules: after,
        adopt: [],
        changes: ruleRowChanges(before, after),
      },
      new Map([[C, "Notes"]]),
    );
    expect(summary).toBe("Rule for Notes: allow without asking → ask");
  });

  test("approval classes list only the kinds that change", () => {
    const changes = classChanges(
      { runs: "ask", sign_in: "ask" },
      { runs: "allow", sign_in: "ask" },
    );
    expect(changes).toEqual([{ class: "runs", from: "ask", to: "allow" }]);
    expect(summarizeApprovalChange({ kind: "classes", base: {}, next: {}, changes })).toBe(
      "runs: ask → allow without asking",
    );
  });

  test("a workspace-wide row and adopted resources are named in the summary", () => {
    const before = [rule({ class: "egress", mode: "ask" })];
    const after = [rule({ class: "egress", mode: "allow" })];
    expect(
      summarizeApprovalChange({
        kind: "rules",
        base_revision: 1,
        rules: after,
        adopt: ["workflow-a", "workflow-b"],
        changes: ruleRowChanges(before, after),
      }),
    ).toBe(
      "Data for AI clients: rule for the whole workspace: ask → allow without asking; Apply the rules to 2 existing resource(s)",
    );
  });

  test("a driver-wide row names every connector of the driver", () => {
    const after = [rule({ area: "http", mode: "allow" })];
    expect(
      summarizeApprovalChange({
        kind: "rules",
        base_revision: 1,
        rules: after,
        adopt: [],
        changes: ruleRowChanges([], after),
      }),
    ).toBe("Rule for every http connector: default → allow without asking");
  });

  test("an empty change says so", () => {
    expect(
      summarizeApprovalChange({
        kind: "rules",
        base_revision: 0,
        rules: [],
        adopt: [],
        changes: [],
      }),
    ).toBe("No change to the current rules");
  });
});

describe("PROJ-9 AC-7: open proposals on the rows they change", () => {
  const change = (rule_ids: string[]): ApprovalChange => ({
    kind: "rules",
    base_revision: 1,
    rules: [],
    adopt: [],
    changes: rule_ids.map((rule_id) => ({
      rule_id,
      class: "operational",
      area: "http",
      connector_id: null,
      operation: null,
      from: "default",
      to: "ask",
    })),
  });
  const proposal = (approval_id: string) => ({
    approval_id,
    expires_at: "2026-12-27T00:00:00.000Z",
    proposed_via: "mcp",
    summary: "s",
  });

  test("a proposal shows on every row its change names, several proposals in order", () => {
    expect(
      openProposalsByRule([
        { ...proposal("a"), change: change(["http|*|*", "workspace|*|*"]) },
        { ...proposal("b"), change: change(["http|*|*"]) },
        {
          ...proposal("c"),
          change: { kind: "classes", base: {}, next: {}, changes: [] },
        },
      ]),
    ).toEqual({
      "http|*|*": [proposal("a"), proposal("b")],
      "workspace|*|*": [proposal("a")],
    });
  });
});
