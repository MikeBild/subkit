import { describe, expect, test } from "bun:test";
import { approvalRuleId } from "./external-approvals-model";
import { rowState, rulesTableRows, type TableView } from "./rules-table-model";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";
const SEND = "POST https://a.example/send";
const LIST = "GET https://a.example/list";

const view: TableView = {
  areas: ["http", "postgres"],
  catalog: [
    { id: A, name: "Alpha Mail", area: "http", environment: "prod", operations: [SEND, LIST] },
    { id: B, name: "Billing DB", area: "postgres", environment: "dev", operations: [] },
    { id: C, name: "Calendar", area: "http", environment: "prod", operations: [] },
  ],
};

describe("AC-1: one table of every row that decides a call", () => {
  test("workspace default first, then each driver with its connectors and their actions", () => {
    const rows = rulesTableRows(view, {}, "");
    expect(rows.map((row) => [row.level, row.target.connector_id, row.target.operation])).toEqual([
      ["workspace", null, null],
      ["driver", null, null],
      ["connector", A, null],
      ["action", A, LIST],
      ["action", A, SEND],
      ["connector", C, null],
      ["driver", null, null],
      ["connector", B, null],
    ]);
    expect(rows.map((row) => row.target.area)).toEqual([
      "workspace",
      "http",
      "http",
      "http",
      "http",
      "http",
      "postgres",
      "postgres",
    ]);
  });

  test("actions loaded later or added by hand join their connector", () => {
    const rows = rulesTableRows(view, { [C]: ["POST /x", "POST /x"] }, "");
    expect(rows.filter((row) => row.target.connector_id === C).map((row) => row.level)).toEqual([
      "connector",
      "action",
    ]);
  });
});

describe("AC-4: search keeps matching rows", () => {
  test("a connector name keeps the connector with all its actions and its driver", () => {
    const rows = rulesTableRows(view, {}, "alpha");
    expect(rows.map((row) => row.level)).toEqual(["driver", "connector", "action", "action"]);
    expect(rows.filter((row) => row.match).map((row) => row.level)).toEqual([
      "connector",
      "action",
      "action",
    ]);
  });

  test("an action name keeps only that action under its connector", () => {
    const rows = rulesTableRows(view, {}, "send");
    expect(rows.map((row) => [row.level, row.target.operation, row.match])).toEqual([
      ["driver", null, false],
      ["connector", null, false],
      ["action", SEND, true],
    ]);
  });

  test("no match leaves no rows", () => {
    expect(rulesTableRows(view, {}, "nothing-like-this")).toEqual([]);
  });
});

describe("AC-2: set here or inherited, and from which level", () => {
  const target = { area: "http", connector_id: A, operation: SEND };
  test("an exact rule is set here", () => {
    expect(rowState([{ ...target, mode: "allow" }], target)).toEqual({
      kind: "set",
      mode: "allow",
    });
  });

  test("the nearest parent decides: connector, then driver, then workspace", () => {
    const rules = [
      { area: "workspace", connector_id: null, operation: null, mode: "ask" as const },
      { area: "http", connector_id: null, operation: null, mode: "allow" as const },
    ];
    expect(rowState(rules, target)).toEqual({ kind: "inherited", mode: "allow", from: "driver" });
    expect(
      rowState([...rules, { area: "http", connector_id: A, operation: null, mode: "ask" }], target),
    ).toEqual({ kind: "inherited", mode: "ask", from: "connector" });
    expect(rowState(rules.slice(0, 1), target)).toEqual({
      kind: "inherited",
      mode: "ask",
      from: "workspace",
    });
  });

  test("Egress rows only inherit Egress rules and default to ask", () => {
    const egress = { ...target, class: "egress" as const };
    expect(
      rowState([{ area: "workspace", connector_id: null, operation: null, mode: "allow" }], egress),
    ).toEqual({ kind: "default", mode: "ask" });
    expect(
      rowState(
        [
          {
            class: "egress",
            area: "workspace",
            connector_id: null,
            operation: null,
            mode: "allow",
          },
        ],
        egress,
      ),
    ).toEqual({ kind: "inherited", mode: "allow", from: "workspace" });
  });

  test("an operational row without any rule follows the default", () => {
    expect(rowState([], target)).toEqual({ kind: "default", mode: null });
  });

  test("row ids match the engine's rule ids", () => {
    const rows = rulesTableRows(view, {}, "send");
    expect(approvalRuleId(rows[2]!.target)).toBe(`http|${A}|${SEND}`);
  });
});
