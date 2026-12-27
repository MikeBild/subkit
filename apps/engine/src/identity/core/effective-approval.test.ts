import { describe, expect, test } from "bun:test";
import type { ApprovalRule } from "./approval-rule-match.ts";
import { effectiveApproval, operationWrites, ruleLevel } from "./effective-approval.ts";

const C = "11111111-1111-4111-8111-111111111111";
const OP = "POST https://api.example.com/v1/send";
const target = { area: "http", connector_id: C, operation: OP };

const row = (r: Partial<ApprovalRule> & Pick<ApprovalRule, "mode">): ApprovalRule => ({
  area: "workspace",
  connector_id: null,
  operation: null,
  ...r,
});

describe("AC-2: the deciding row and its level for one target", () => {
  test("the action rule decides before connector, driver and workspace", () => {
    const rules = [
      row({ mode: "ask" }),
      row({ area: "http", mode: "ask" }),
      row({ area: "http", connector_id: C, mode: "ask" }),
      row({ area: "http", connector_id: C, operation: OP, mode: "allow" }),
    ];
    expect(effectiveApproval(rules, target, true, "governed").operational).toEqual({
      decided_by: "rule",
      mode: "allow",
      level: "action",
      rule: rules[3]!,
    });
  });

  test("falls back to connector, then driver, then workspace", () => {
    const connector = row({ area: "http", connector_id: C, mode: "allow" });
    const driver = row({ area: "http", mode: "allow" });
    const workspace = row({ mode: "allow" });
    expect(
      effectiveApproval([connector, driver, workspace], target, true, "governed").operational,
    ).toMatchObject({ level: "connector", rule: connector });
    expect(
      effectiveApproval([driver, workspace], target, true, "governed").operational,
    ).toMatchObject({
      level: "driver",
      rule: driver,
    });
    expect(effectiveApproval([workspace], target, true, "governed").operational).toMatchObject({
      level: "workspace",
      rule: workspace,
    });
  });

  test("Egress is decided by Egress rows only", () => {
    const operational = row({ area: "http", connector_id: C, mode: "allow" });
    const egress = row({ class: "egress", area: "http", connector_id: C, mode: "allow" });
    const result = effectiveApproval([operational, egress], target, true, "governed");
    expect(result.operational.rule).toEqual(operational);
    expect(result.egress).toEqual({
      decided_by: "rule",
      mode: "allow",
      level: "connector",
      rule: egress,
    });
  });

  test("without a row: Egress asks, a write asks, a read is allowed", () => {
    expect(effectiveApproval([], target, true, "governed")).toEqual({
      operational: { decided_by: "default", mode: "ask", level: null, rule: null },
      egress: { decided_by: "default", mode: "ask", level: null, rule: null },
    });
    expect(effectiveApproval([], target, false, "governed").operational.mode).toBe("allow");
  });

  test("a connector the rules do not govern yet: the operational class falls back to the default, Egress still follows its rows", () => {
    const connector = row({ area: "http", connector_id: C, mode: "allow" });
    const egress = row({ class: "egress", mode: "allow" });
    const write = effectiveApproval([connector, egress], target, true, "not_adopted");
    expect(write.operational).toEqual({
      decided_by: "not_adopted",
      mode: "ask",
      level: null,
      rule: null,
    });
    expect(write.egress).toEqual({
      decided_by: "rule",
      mode: "allow",
      level: "workspace",
      rule: egress,
    });
    const ask = row({ area: "http", connector_id: C, mode: "ask" });
    expect(effectiveApproval([ask], target, false, "not_adopted").operational).toEqual({
      decided_by: "not_adopted",
      mode: "allow",
      level: null,
      rule: null,
    });
    expect(effectiveApproval([ask], target, false, "governed").operational).toMatchObject({
      decided_by: "rule",
      mode: "ask",
    });
  });

  test("ruleLevel names the level of a stored row", () => {
    expect(ruleLevel(row({ mode: "ask" }))).toBe("workspace");
    expect(ruleLevel(row({ area: "s3", mode: "ask" }))).toBe("driver");
    expect(ruleLevel(row({ area: "s3", connector_id: C, mode: "ask" }))).toBe("connector");
    expect(ruleLevel(row({ area: "s3", connector_id: C, operation: "PUT", mode: "ask" }))).toBe(
      "action",
    );
  });
});

describe("operationWrites", () => {
  test("judges reads and writes like the runtime gate", () => {
    expect(operationWrites("http", "GET https://a.example/x")).toBe(false);
    expect(operationWrites("http", "POST https://a.example/x")).toBe(true);
    expect(operationWrites("graphql", "query")).toBe(false);
    expect(operationWrites("graphql", "mutation")).toBe(true);
    expect(operationWrites("postgres", "read")).toBe(false);
    expect(operationWrites("s3", "LIST")).toBe(false);
    expect(operationWrites("s3", "PUT")).toBe(true);
    expect(operationWrites("mcp", "send_message")).toBe(true);
    expect(operationWrites("http", null)).toBe(true);
  });
});
