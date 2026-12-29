import { describe, expect, test } from "bun:test";
import { type TranslationKey, translate } from "@/lib/i18n";
import { approvalRuleId, httpRuleTarget, ruleCoverageLines } from "./external-approvals-model";

const en = (key: TranslationKey, values?: Record<string, string | number>) =>
  translate("en", key, values);

const CONNECTOR = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const names = (id: string) => (id === CONNECTOR ? "GitHub QA" : undefined);

describe("workspace approval rules in plain words", () => {
  test("each rule says what it covers and how often it applied", () => {
    const operation = {
      area: "http",
      connector_id: CONNECTOR,
      operation: "POST https://api.github.com/repos/x/y/issues",
      mode: "allow" as const,
    };
    const lines = ruleCoverageLines(
      [
        { area: "workspace", connector_id: null, operation: null, mode: "ask" },
        { area: "http", connector_id: CONNECTOR, operation: null, mode: "allow" },
        operation,
      ],
      names,
      { [approvalRuleId(operation)]: 3 },
      en,
    );
    expect(lines.map((line) => line.text)).toEqual([
      en("workspace.approvals.covers.askWorkspace"),
      "Writes to GitHub QA run without asking.",
      en("workspace.approvals.covers.allowOperation", {
        connector: "GitHub QA",
        operation: "POST https://api.github.com/repos/x/y/issues",
      }),
    ]);
    expect(lines.map((line) => line.uses)).toEqual([0, 0, 3]);
  });

  test("an HTTP target is a method with a connector path or a URL on its origin", () => {
    const origin = "https://notes.example.test";
    expect(httpRuleTarget("POST /notes", origin)).toBe("POST /notes");
    expect(httpRuleTarget(" post  /notes ", origin)).toBe("POST /notes");
    expect(httpRuleTarget("POST https://notes.example.test/notes", origin)).toBe(
      "POST https://notes.example.test/notes",
    );
    expect(httpRuleTarget("POST https://elsewhere.example.test/notes", origin)).toBeNull();
    expect(httpRuleTarget("/notes", origin)).toBeNull();
    expect(httpRuleTarget("SEND /notes", origin)).toBeNull();
  });

  test("a rule names the existing resources it does not reach yet", () => {
    const NOTES = "0b8f3f6a-1c1e-4c62-9a43-7a0c2d1e5f10";
    const SQL = "5d3c1a9e-8b4f-4a3e-9c2d-1e0f6a7b8c9d";
    const legacy = [
      { id: NOTES, name: "Notes", kind: "connector" },
      { id: SQL, name: "Warehouse", kind: "connector" },
      { id: "wf-1", name: "Old export", kind: "workflow" },
    ];
    const areaOf = (id: string) => (id === NOTES ? "http" : id === SQL ? "postgres" : undefined);
    const lines = ruleCoverageLines(
      [
        {
          area: "http",
          connector_id: NOTES,
          operation: "POST https://notes.example.test/notes",
          mode: "allow",
        },
        { area: "http", connector_id: null, operation: null, mode: "allow" },
        { area: "workspace", connector_id: null, operation: null, mode: "allow" },
        { area: "http", connector_id: CONNECTOR, operation: null, mode: "allow" },
      ],
      (id) => (id === NOTES ? "Notes" : names(id)),
      {},
      en,
      { legacy, areaOf },
    );
    expect(lines.map((line) => line.notYet.map((item) => item.name))).toEqual([
      ["Notes"],
      ["Notes"],
      ["Notes", "Warehouse"],
      [],
    ]);
  });

  test("a rule id matches the engine's id and a removed connector still reads", () => {
    const rule = {
      area: "mcp",
      connector_id: "gone",
      operation: "create_page",
      mode: "ask" as const,
    };
    expect(approvalRuleId(rule)).toBe("mcp|gone|create_page");
    expect(ruleCoverageLines([rule], names, {}, en)[0]?.text).toBe(
      "create_page on (removed connector) asks first.",
    );
    expect(
      ruleCoverageLines(
        [{ area: "postgres", connector_id: null, operation: null, mode: "allow" }],
        names,
        {},
        en,
      )[0]?.text,
    ).toBe("Writes through SQL run without asking.");
  });
});

test("Egress coverage has its own identity and includes legacy connectors", () => {
  const rule = {
    class: "egress" as const,
    area: "http",
    connector_id: CONNECTOR,
    operation: null,
    mode: "allow" as const,
  };
  expect(approvalRuleId(rule)).toBe(`egress|http|${CONNECTOR}|*`);
  const [line] = ruleCoverageLines([rule], names, {}, en, {
    legacy: [{ id: CONNECTOR, name: "GitHub QA", kind: "connector" }],
    areaOf: () => "http",
  });
  expect(line?.notYet).toEqual([]);
  expect(line?.text).toContain("Data for AI clients");
  expect(line?.text).not.toContain("Writes");
});
