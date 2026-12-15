import { describe, expect, test } from "bun:test";
import type { ExternalApprovalRule } from "../../db/index.ts";
import {
  approvalRuleId,
  boundaryEffectsOf,
  type DeclaredEffect,
  effectsWithin,
  governingRule,
  matchApprovalRule,
  requiresHumanApproval,
} from "./approval-rule-match.ts";

const GITHUB = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const SEND: DeclaredEffect = {
  area: "http",
  connector_id: GITHUB,
  operation: "POST https://api.github.com/issues",
  write: true,
};
const READ: DeclaredEffect = {
  ...SEND,
  operation: "GET https://api.github.com/issues",
  write: false,
};
const allow = (rule: Omit<ExternalApprovalRule, "mode">): ExternalApprovalRule => ({
  ...rule,
  mode: "allow",
});

describe("matchApprovalRule", () => {
  test("an allow rule on the exact operation covers the write and names itself", () => {
    const rule = allow({ area: "http", connector_id: GITHUB, operation: SEND.operation });
    expect(matchApprovalRule({ revision: 4, rules: [rule] }, [READ, SEND])).toEqual({
      covered: true,
      rule_ids: [approvalRuleId(rule)],
      revision: 4,
    });
  });

  test("the most specific rule wins: an ask on the operation beats an allow on the connector", () => {
    const rules: ExternalApprovalRule[] = [
      allow({ area: "http", connector_id: GITHUB, operation: null }),
      { area: "http", connector_id: GITHUB, operation: SEND.operation, mode: "ask" },
    ];
    expect(matchApprovalRule({ revision: 1, rules }, [SEND])).toEqual({
      covered: false,
      reason: "ask_rule",
    });
  });

  test("one uncovered write, an undeclared effect or no write at all is no match", () => {
    const rules = [allow({ area: "http", connector_id: GITHUB, operation: SEND.operation })];
    const other = { ...SEND, operation: "DELETE https://api.github.com/issues/1" };
    expect(matchApprovalRule({ revision: 1, rules }, [SEND, other])).toMatchObject({
      reason: "uncovered_write",
    });
    expect(matchApprovalRule({ revision: 1, rules }, [SEND, null])).toMatchObject({
      reason: "undeclared_effect",
    });
    expect(matchApprovalRule({ revision: 1, rules }, [READ])).toMatchObject({
      reason: "no_writes",
    });
  });

  test("a workspace allow default covers every declared write", () => {
    const rule = allow({ area: "workspace", connector_id: null, operation: null });
    expect(matchApprovalRule({ revision: 2, rules: [rule] }, [SEND])).toEqual({
      covered: true,
      rule_ids: ["workspace|*|*"],
      revision: 2,
    });
  });
});

describe("requiresHumanApproval", () => {
  const policy = {
    revision: 1,
    rules: [allow({ area: "http", connector_id: GITHUB, operation: null })],
  };

  test("a matching rule approves, read-only needs none, anything else asks", () => {
    expect(requiresHumanApproval({ effects: [SEND], policy })).toEqual({
      required: false,
      reason: "rule",
      rule_ids: [`http|${GITHUB}|*`],
      revision: 1,
    });
    expect(
      requiresHumanApproval({
        effects: [READ],
        policy: { revision: 1, rules: [] },
      }),
    ).toEqual({ required: false, reason: "read_only" });
    expect(
      requiresHumanApproval({
        effects: [SEND],
        policy: { revision: 1, rules: [] },
      }),
    ).toEqual({ required: true, reason: "none" });
  });

  test("a matching workspace rule confirms ahead of an already confirmed boundary", () => {
    expect(
      requiresHumanApproval({
        effects: [SEND],
        policy,
        boundary: { effects: [], confirmed: [{ authority_id: "a1", effects: [] }] },
      }),
    ).toMatchObject({ required: false, reason: "rule" });
  });
});

describe("a version against the effects a person already confirmed", () => {
  const read = { step_id: "a", effect: "read", connector_id: "c1", target: "https://api.test/x" };
  const write = { step_id: "b", effect: "write", connector_id: "c2", target: "https://api.test/y" };
  const policy = { revision: 1, rules: [] };

  test("a version within the confirmed effects needs nothing further", () => {
    expect(
      requiresHumanApproval({
        effects: [SEND],
        policy,
        boundary: {
          effects: [{ ...read, step_id: "renamed" }],
          confirmed: [{ authority_id: "a1", effects: [read, write] }],
        },
      }),
    ).toEqual({ required: false, reason: "confirmed", authority_id: "a1" });
  });

  test("a version whose effects grow beyond the confirmed ones asks again", () => {
    expect(
      requiresHumanApproval({
        effects: [SEND],
        policy,
        boundary: { effects: [read, write], confirmed: [{ authority_id: "a1", effects: [read] }] },
      }),
    ).toEqual({ required: true, reason: "none" });
  });

  test("effects compare without step ids", () => {
    expect(effectsWithin([{ ...write, step_id: "z" }], [write])).toBe(true);
    expect(effectsWithin([{ ...write, target: "https://other.test" }], [write])).toBe(false);
  });

  test("no declared effects fall within any confirmed boundary", () => {
    expect(
      requiresHumanApproval({
        effects: [SEND],
        policy,
        boundary: { effects: [], confirmed: [{ authority_id: "a2", effects: [] }] },
      }),
    ).toEqual({ required: false, reason: "confirmed", authority_id: "a2" });
  });

  test("the first covering boundary wins", () => {
    expect(
      requiresHumanApproval({
        effects: [SEND],
        policy,
        boundary: {
          effects: [write],
          confirmed: [
            { authority_id: "a1", effects: [read] },
            { authority_id: "a2", effects: [write] },
          ],
        },
      }).authority_id,
    ).toBe("a2");
  });
});

describe("effectsWithin", () => {
  test("key order, tenant ids and undefined fields do not matter", () => {
    expect(
      effectsWithin(
        [{ target: "t", effect: "read", tenant_id: "x", extra: undefined }],
        [{ effect: "read", target: "t" }],
      ),
    ).toBe(true);
  });

  test("nested values compare by content", () => {
    const nested = { effect: "write", scope: { fields: ["b", "a"], limit: null } };
    expect(
      effectsWithin([nested], [{ ...nested, scope: { limit: null, fields: ["b", "a"] } }]),
    ).toBe(true);
    expect(
      effectsWithin([nested], [{ ...nested, scope: { fields: ["a", "b"], limit: null } }]),
    ).toBe(false);
  });

  test("an undefined list entry reads as null", () => {
    expect(effectsWithin([{ values: [undefined] }], [{ values: [null] }])).toBe(true);
  });
});

describe("boundaryEffectsOf", () => {
  const read = { step_id: "a", effect: "read", target: "https://api.test/x" };
  const write = { step_id: "b", effect: "write", target: "https://api.test/y" };

  test("reads the object entries of the manifest effects", () => {
    expect(boundaryEffectsOf({ effects: [read, null, "x", [write], write] })).toEqual([
      read,
      write,
    ]);
  });

  test("returns null without an effects list", () => {
    expect(boundaryEffectsOf(null)).toBeNull();
    expect(boundaryEffectsOf({})).toBeNull();
    expect(boundaryEffectsOf({ effects: "none" })).toBeNull();
  });
});

test("bug #1366: Egress allows never authorize workflow writes", () => {
  const rule = {
    area: "workspace",
    connector_id: null,
    operation: null,
    mode: "allow" as const,
    class: "egress" as const,
  };
  expect(matchApprovalRule({ revision: 1, rules: [rule] }, [SEND])).toEqual({
    covered: false,
    reason: "uncovered_write",
  });
});

test("bug #1366: Egress specificity is independent at workspace, driver, connector and action scopes", () => {
  const target = { ...READ, class: "egress" as const };
  const workspace = {
    area: "workspace",
    connector_id: null,
    operation: null,
    class: "egress" as const,
    mode: "ask" as const,
  };
  const driver = { ...workspace, area: "http", mode: "allow" as const };
  const connector = { ...driver, connector_id: GITHUB, mode: "ask" as const };
  const action = { ...target, mode: "allow" as const };
  const unrelated = { ...READ, mode: "ask" as const };
  expect(governingRule([unrelated, workspace], target)).toEqual(workspace);
  expect(governingRule([unrelated, workspace, driver], target)).toEqual(driver);
  expect(governingRule([workspace, driver, connector, unrelated], target)).toEqual(connector);
  expect(governingRule([workspace, driver, connector, action, unrelated], target)).toEqual(action);
  expect(approvalRuleId(action)).not.toBe(approvalRuleId(unrelated));
  expect(governingRule([action], READ)).toBeNull();
});
