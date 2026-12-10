import { expect, test } from "bun:test";
import ts from "typescript";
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
  "message(...returnedEmpty())",
  "objectMessage(...returnedEmpty())",
  "message(...returnedOverride())",
  "message(...returnedUndefined())",
  "shift(...returnedPrefix(), ...returnedOverride())",
  "shift(...prefix, ...override)",
])
  test(`R8 tuple positions match runtime: ${invocation}`, () => {
    const declarations = `
      const returnedEmpty = (): readonly [] => [];
      const returnedOverride = (): readonly ["other"] => ["other"];
      const returnedUndefined = (): readonly [undefined] => [undefined];
      const returnedPrefix = (): readonly ["prefix"] => ["prefix"];
      const empty = []; const prefix = ["prefix"]; const override = ["other"];
      function objectMessage({ selected: key = "default" } = {}) { t(key); t(key, {origin: "value"}); }
      function message(key = "default") { t(key); t(key, {origin: "value"}); }
      function shift(prefix, key = "default") { t(key); t(key, {origin: "value"}); }
    `;
    const recorded: [string, Record<string, string>][] = [];
    new Function("t", ts.transpile(declarations + invocation))((key: string, values = {}) =>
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

for (const shape of ["string[]", "readonly [string?]", "readonly [string, ...string[]]"])
  test(`R8 returned variable tuple shapes remain unresolved: ${shape}`, () => {
    const uses = substitutionUses(`
      import { useI18n } from "@/lib/i18n-context";
      const { t } = useI18n();
      declare function values(): ${shape};
      function message(prefix, key = "default") { t(key); }
      message(...values(), "other");
    `);
    expect([...uses]).toEqual([]);
  });

for (const invocation of [
  "message(...args())",
  "message(select())",
  "message(blockSelect())",
  "message(bareSelect())",
  "message(forwardSelect())",
  "message(selected)",
  "message(object.value)",
  'message(object["value"])',
  "message(nested.inner.value)",
  "message(alias)",
  "message((alias as typeof selected))",
  'message(choose ? "other" : undefined)',
])
  test(`R8 finite alternatives match both runtime branches: ${invocation}`, () => {
    const declarations = `
    const args = (): readonly ["other" | undefined] => [choose ? "other" : undefined];
    function message(key = "default") { t(key); t(key, {origin: "value"}); }
    const select = (): "other" | undefined => choose ? "other" : undefined;
    function blockSelect(): "other" | undefined { if (choose) return "other"; return undefined; }
    function bareSelect(): "other" | undefined { if (!choose) return; return "other"; }
    const forwardSelect = () => select();
    const selected = choose ? "other" : undefined;
    const alias = selected;
    const object = { value: selected } as const;
    const nested = { inner: object } as const;
    ${invocation};
  `;
    const expected = new Map<string, Record<string, string>[]>();
    for (const choose of [false, true])
      new Function("choose", "t", ts.transpile(declarations))(choose, (key: string, values = {}) =>
        expected.set(key, [
          ...(expected.get(key) ?? []),
          Object.fromEntries(Object.keys(values).map((name) => [name, " "])),
        ]),
      );
    const uses = substitutionUses(`
    import { useI18n } from "@/lib/i18n-context";
    const { t } = useI18n();
    declare const choose: boolean;
    ${declarations}
  `);
    expect(uses).toEqual(expected);
  });

test("R8 unknown scalar returns do not invent key alternatives", () => {
  const uses = substitutionUses(`
    import { useI18n } from "@/lib/i18n-context";
    const { t } = useI18n();
    declare function select(): string;
    function message(key = "default") { t(key); }
    message(select());
  `);
  expect([...uses]).toEqual([]);
});

test("R8 an undefined initializer does not invent a key or recurse", () => {
  const uses = substitutionUses(`
    import { useI18n } from "@/lib/i18n-context";
    const { t } = useI18n();
    function message({ key = undefined }: {key?: string}) { t(key); }
    message({});
  `);
  expect([...uses]).toEqual([]);
});

test("R8 unknown property values remain distinct from undefined", () => {
  const uses = substitutionUses(`
    import { useI18n } from "@/lib/i18n-context";
    const { t } = useI18n();
    declare const object: {value: string};
    function message(key = "default") { t(key); }
    message(object.value);
  `);
  expect([...uses]).toEqual([]);
});

test("R8 nested defaults preserve supplied alternatives and undefined aliases", () => {
  const uses = substitutionUses(`
    import { useI18n } from "@/lib/i18n-context";
    const { t } = useI18n();
    function message({ payload: { key: renamed = "default" } }: {payload: {key?: "other"}}) {
      t(renamed); t(renamed, {origin: "example.test"});
    }
    const absent = undefined;
    message({payload: {key: absent}});
    const key = "other";
    message({payload: {key}});
  `);
  expect([...uses]).toEqual([
    ["default", [{}, { origin: " " }]],
    ["other", [{}, { origin: " " }]],
  ]);
});

for (const object of [
  '{ value: choose ? "other" : undefined, ...{ value: "other" } }',
  '{ ...{ value: undefined }, value: "other" }',
  '{ value: choose ? "other" : undefined, ...{ [field]: "other" } }',
  '{ value: "default", ...(choose ? { [field]: "other" } : {}) }',
  '{ value: "other", ...{ value: undefined } }',
  '{ value: "default", ...(choose ? { value: "other" } : {}) }',
  '{ value: "default", ...{}, ...{ value: "other" } }',
])
  test(`R8 object assignment order matches runtime: ${object}`, () => {
    const declarations = `
      const field = "value"; const selected = ${object};
      function message(key = "default") { t(key); t(key, {origin: "value"}); }
      message(selected.value);
    `;
    const expected = new Map<string, Record<string, string>[]>();
    for (const choose of [false, true])
      new Function("choose", "t", ts.transpile(declarations))(choose, (key: string, values = {}) =>
        expected.set(key, [
          ...(expected.get(key) ?? []).filter(
            (entry) =>
              JSON.stringify(entry) !==
              JSON.stringify(Object.fromEntries(Object.keys(values).map((name) => [name, " "]))),
          ),
          Object.fromEntries(Object.keys(values).map((name) => [name, " "])),
        ]),
      );
    const uses = substitutionUses(`
      import { useI18n } from "@/lib/i18n-context";
      const { t } = useI18n(); declare const choose: boolean;
      ${declarations}
    `);
    expect(uses).toEqual(expected);
  });

for (const body of [
  'if (choose) return "other";',
  'if (choose) return "other"; else return "other";',
  'if (choose) return "other"; throw new Error("stop");',
  'try { if (choose) return "other"; } finally {}',
  'try { return "other"; } finally {}',
  'try { if (choose) return; } finally { return "other"; }',
  'try { return; } finally { if (choose) return "other"; }',
  'try { return; } finally { throw new Error("stop"); }',
])
  test(`R8 function completion matches runtime: ${body}`, () => {
    const declarations = `
    function select(): "other" | undefined { ${body} }
    function message(key = "default") { t(key); t(key, {origin: "value"}); }
    message(select());
  `;
    const expected = new Map<string, Record<string, string>[]>();
    for (const choose of [false, true]) {
      try {
        new Function("choose", "t", ts.transpile(declarations))(choose, (key: string) =>
          expected.set(key, [{}, { origin: " " }]),
        );
      } catch {}
    }
    const uses = substitutionUses(`
    import { useI18n } from "@/lib/i18n-context";
    const { t } = useI18n(); declare const choose: boolean;
    ${declarations}
  `);
    expect(uses).toEqual(expected);
  });
