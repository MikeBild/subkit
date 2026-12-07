import { describe, expect, test } from "bun:test";
import { type TranslationKey, translate } from "@/lib/i18n";
import { approvalRuleId, ruleCoverageLines } from "./external-approvals-model";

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
