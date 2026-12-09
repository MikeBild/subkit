import { expect, test } from "bun:test";
import { substitutionUses } from "./calm-copy-substitutions.test-support";

for (const invocation of [
  "message(...[])",
  "objectMessage(...[])",
  "objectMessage(...[{}])",
  'objectMessage(...[{ selected: "other" }])',
  "message(...[undefined])",
  'message(...["other"])',
  'shift(...[], "prefix", ...[], "other")',
  'shift(...["prefix"], ...[])',
  'shift(...["prefix", "other"])',
  'shift(...[...[], "prefix"], ...[undefined])',
  "message(...empty)",
  "shift(...prefix, ...override)",
])
  test(`R8 tuple positions match runtime: ${invocation}`, () => {
    const declarations = `
      const empty = []; const prefix = ["prefix"]; const override = ["other"];
      function objectMessage({ selected: key = "default" } = {}) { t(key); t(key, {origin: "value"}); }
      function message(key = "default") { t(key); t(key, {origin: "value"}); }
      function shift(prefix, key = "default") { t(key); t(key, {origin: "value"}); }
    `;
    const recorded: [string, Record<string, string>][] = [];
    new Function("t", declarations + invocation)((key: string, values = {}) =>
      recorded.push([key, Object.fromEntries(Object.keys(values).map((name) => [name, " "]))]),
    );
    const uses = substitutionUses(`
      import { useI18n } from "@/lib/i18n-context";
      const { t } = useI18n(); ${declarations} ${invocation};
    `);
    expect([...uses]).toEqual([[recorded[0]![0], recorded.map(([, values]) => values)]]);
  });

test("R8 unresolved spreads do not prove omission or shift later arguments", () => {
  const uses = substitutionUses(`
    import { useI18n } from "@/lib/i18n-context";
    const { t } = useI18n();
    function message(prefix, key = "default") { t(key); }
    function caller(values: string[]) { message(...values, "other"); }
  `);
  expect([...uses]).toEqual([]);
});
