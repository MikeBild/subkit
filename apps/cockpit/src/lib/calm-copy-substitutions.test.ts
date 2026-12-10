import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { copy, violations } from "./calm-copy.test-support";
import {
  productionSubstitutionUses,
  renderedGlossaryText,
  substitutionUses,
} from "./calm-copy-substitutions.test-support";

for (const locale of ["de", "en"])
  for (const before of [true, false])
    test(`R8 retains each caller's visible text: ${locale}, bare first=${before}`, () => {
      const source = readFileSync(
        new URL("../features/settings/external-approvals.tsx", import.meta.url),
        "utf8",
      );
      const bare = 't("workspace.approvals.httpTargetInvalid")';
      const uses = substitutionUses(before ? bare + ";\n" + source : source + "\n" + bare);
      const entry = copy.find(
        (item) =>
          item.catalog === "cockpit" &&
          item.locale === locale &&
          item.key === "workspace.approvals.httpTargetInvalid",
      )!;
      const clean = renderedGlossaryText(entry, substitutionUses(source));
      expect(clean).not.toContain("{origin}");
      expect(violations([{ ...entry, key: "visible.fixture", text: clean }], "R8")).toEqual([]);
      const displayed = renderedGlossaryText(entry, uses);
      expect(displayed).toContain("{origin}");
      expect(
        violations([{ ...entry, key: "visible.fixture", text: displayed }], "R8"),
      ).toHaveLength(1);
    });
for (const method of [false, true, "alias", "direct", "import"])
  test(`R8 scans bare uses in another real component: method=${method}`, () => {
    const uses = productionSubstitutionUses((path) => {
      const source = readFileSync(new URL(path, import.meta.url), "utf8");
      return path.endsWith("/mcp-change-approvals.tsx")
        ? source
            .replace(
              "const { t } = useI18n();",
              method === "direct" || method === "import"
                ? "const translate = useI18n().t;"
                : method === "alias"
                  ? "const { t: translate } = useI18n();"
                  : method
                    ? "const i18n = useI18n(); const { t } = i18n;"
                    : "const { t } = useI18n();",
            )
            .replace(
              't("workspace.mcpChanges.loadFailed")',
              method === "alias" || method === "direct" || method === "import"
                ? 'translate("workspace.approvals.httpTargetInvalid")'
                : method
                  ? 'i18n.t("workspace.approvals.httpTargetInvalid")'
                  : 't("workspace.approvals.httpTargetInvalid")',
            )
            .replace(
              "import { useI18n }",
              method === "import" ? "import { useI18n as useCopy }" : "import { useI18n }",
            )
            .replaceAll("useI18n()", method === "import" ? "useCopy()" : "useI18n()")
        : source;
    });
    for (const locale of ["de", "en"]) {
      const entry = copy.find(
        (item) =>
          item.catalog === "cockpit" &&
          item.locale === locale &&
          item.key === "workspace.approvals.httpTargetInvalid",
      )!;
      const clean = renderedGlossaryText(entry);
      expect(clean).not.toContain("{origin}");
      const displayed = renderedGlossaryText(entry, uses);
      expect(displayed).toContain("{origin}");
      expect(
        violations([{ ...entry, key: "visible.fixture", text: displayed }], "R8"),
      ).toHaveLength(1);
    }
  });
test("R8 method calls retain supplied arguments and intentionally visible placeholders", () => {
  const uses = substitutionUses(
    'import { useI18n } from "@/lib/i18n-context"; const i18n = useI18n(); i18n.t("fixture", { origin: url }); i18n.t("fixture");',
  );
  expect(
    renderedGlossaryText({ catalog: "cockpit", key: "fixture", text: "{origin} MCP" }, uses),
  ).toBe("  MCP\n{origin} MCP");
});
test("R8 follows a destructured context alias with supplied and bare calls separately", () => {
  const uses = substitutionUses(
    'import { useI18n } from "@/lib/i18n-context"; const context = useI18n(); const { t: translate } = context; translate("fixture", { origin: url }); translate("fixture");',
  );
  expect(
    renderedGlossaryText({ catalog: "cockpit", key: "fixture", text: "{origin} MCP" }, uses),
  ).toBe("  MCP\n{origin} MCP");
});
for (const binding of [
  "const translate = useI18n().t;",
  "const first = useI18n().t; const translate = first;",
  "const context = useI18n(); const other = context; const translate = other.t;",
  "const { t: first } = useI18n(); const translate = first;",
])
  test(`R8 resolves translator binding: ${binding}`, () => {
    const uses = substitutionUses(
      'import { useI18n } from "@/lib/i18n-context"; ' +
        binding +
        ' translate("fixture", { origin: url }); translate("fixture");',
    );
    expect(
      renderedGlossaryText({ catalog: "cockpit", key: "fixture", text: "{origin} MCP" }, uses),
    ).toBe("  MCP\n{origin} MCP");
  });
test("R8 resolves local aliases without confusing another scope's binding", () => {
  const uses = substitutionUses(`
    import { useI18n } from "@/lib/i18n-context";
    function visible() { const translate = useI18n().t; const next = translate; next("fixture"); }
    function unrelated() { const translate = unrelatedFunction; translate("fixture", {origin: url}); }
  `);
  expect(uses.get("fixture")).toEqual([{}]);
});
test("R8 ignores a foreign hook with the same imported name", () => {
  expect(
    substitutionUses(
      'import { useI18n } from "foreign"; const translate = useI18n().t; translate("fixture");',
    ).has("fixture"),
  ).toBe(false);
});
for (const setup of [
  'import { useI18n as useCopy } from "@/lib/i18n-context"; const hook = useCopy; const translate = hook().t;',
  'import { useI18n as useCopy } from "@/lib/i18n-context"; const { t: translate } = useCopy();',
])
  test(`R8 follows imported hook aliases: ${setup}`, () => {
    expect(
      substitutionUses(setup + ' translate("fixture"); translate("fixture", {origin: url});').get(
        "fixture",
      ),
    ).toEqual([{}, { origin: " " }]);
  });
test("R8 ignores a local hook shadowing the imported hook", () => {
  expect(
    substitutionUses(
      'import { useI18n } from "@/lib/i18n-context"; function other(useI18n) { const translate = useI18n().t; translate("fixture"); }',
    ).has("fixture"),
  ).toBe(false);
});
test("R8 rejects a same-named export from a resolved foreign module", () => {
  const caller = new URL("../features/settings/mcp-change-approvals.tsx", import.meta.url).pathname;
  expect(
    substitutionUses(
      'import { useI18n as useCopy } from "../../lib/i18n"; const translate = useCopy().t; translate("fixture");',
      caller,
    ).has("fixture"),
  ).toBe(false);
});

test("R8 keeps relative imported aliases distinct from shadowing parameters", () => {
  const caller = new URL("../features/settings/mcp-change-approvals.tsx", import.meta.url).pathname;
  expect(
    substitutionUses(
      'import { useI18n as useCopy } from "../../lib/i18n-context"; function other(useCopy) { const translate = useCopy().t; translate("fixture"); }',
      caller,
    ).has("fixture"),
  ).toBe(false);
});

for (const setup of [
  "const context = CopyContext; const translate = context.useI18n().t;",
  "const { useI18n: hook } = CopyContext; const translate = hook().t;",
  "const hook = CopyContext.useI18n; const translate = hook().t;",
])
  test(`R8 follows namespace export aliases: ${setup}`, () => {
    expect(
      substitutionUses(
        'import * as CopyContext from "@/lib/i18n-context"; ' +
          setup +
          ' translate("fixture"); translate("fixture", {origin: url});',
      ).get("fixture"),
    ).toEqual([{}, { origin: " " }]);
  });

for (const source of [
  'import * as CopyContext from "@/lib/i18n"; const translate = CopyContext.useI18n().t; translate("fixture");',
  'import * as CopyContext from "@/lib/i18n-context"; function other(CopyContext) { const translate = CopyContext.useI18n().t; translate("fixture"); }',
  'import * as CopyContext from "@/lib/i18n-context"; const translate = CopyContext.other().t; translate("fixture");',
])
  test(`R8 distinguishes unrelated namespace bindings: ${source}`, () => {
    expect(substitutionUses(source).has("fixture")).toBe(false);
  });

for (const setup of [
  'const translate = CopyContext["useI18n"]()["t"];',
  'const hookKey = "useI18n"; const methodKey = "t"; const translate = CopyContext[hookKey]()[methodKey];',
  'const context = (CopyContext["useI18n"])(); const translate = (context["t"]);',
  'const { ["useI18n"]: hook } = CopyContext; const { ["t"]: translate } = hook();',
])
  test(`R8 resolves statically known members: ${setup}`, () => {
    expect(
      substitutionUses(
        'import * as CopyContext from "@/lib/i18n-context"; ' +
          setup +
          ' translate("fixture"); translate("fixture", {origin: url});',
      ).get("fixture"),
    ).toEqual([{}, { origin: " " }]);
  });

for (const setup of [
  'import * as CopyContext from "@/lib/i18n"; const translate = CopyContext["useI18n"]()["t"]; translate("fixture");',
  'import * as CopyContext from "@/lib/i18n-context"; function other(CopyContext) { CopyContext["useI18n"]()["t"]("fixture"); }',
  'import * as CopyContext from "@/lib/i18n-context"; const key = "useI18n"; function other(key: string) { CopyContext[key]()["t"]("fixture"); }',
  'import * as CopyContext from "@/lib/i18n-context"; const translate = CopyContext["other"]()["t"]; translate("fixture");',
])
  test(`R8 does not invent a static member binding: ${setup}`, () => {
    expect(substitutionUses(setup).has("fixture")).toBe(false);
  });

for (const key of [
  'const messageKey = "fixture";',
  'const first = "fixture"; const messageKey = first;',
  'const keys = { message: "fixture" } as const; const messageKey = keys.message;',
])
  test(`R8 retains per-call arguments for a static key: ${key}`, () => {
    expect(
      substitutionUses(
        'import { useI18n } from "@/lib/i18n-context"; const translate = useI18n().t; ' +
          key +
          " translate(messageKey); translate(messageKey, {origin: url});",
      ).get("fixture"),
    ).toEqual([{}, { origin: " " }]);
  });

test("R8 does not confuse a shadowed dynamic key with an outer constant", () => {
  const uses = substitutionUses(
    'import { useI18n } from "@/lib/i18n-context"; const translate = useI18n().t; const messageKey = "fixture"; function other(messageKey: string) { translate(messageKey); } translate(messageKey, {origin: url});',
  );
  expect(uses.get("fixture")).toEqual([{ origin: " " }]);
});

test("R8 records every finite key alternative with each call's own values", () => {
  const uses = substitutionUses(`
    import { useI18n } from "@/lib/i18n-context";
    const translate = useI18n().t;
    const messageKey = condition ? "first" : "second";
    translate(messageKey);
    translate(messageKey, {origin: url});
  `);
  expect([...uses.keys()].sort()).toEqual(["first", "second"]);
  for (const key of ["first", "second"]) expect(uses.get(key)).toEqual([{}, { origin: " " }]);
});

test("R8 does not invent finite alternatives for a key widened to string", () => {
  const uses = substitutionUses(`
    import { useI18n } from "@/lib/i18n-context";
    const translate = useI18n().t;
    function render(dynamic: string) {
      const messageKey = condition ? "fixture" : dynamic;
      translate(messageKey);
    }
    translate("fixture", {origin: url});
  `);
  expect([...uses.entries()]).toEqual([["fixture", [{ origin: " " }]]]);
});

for (const locale of ["de", "en"])
  test(`R8 resolves imported key exports at the real settings caller: ${locale}`, () => {
    const dir = mkdtempSync(new URL("./imported-key-fixtures-", import.meta.url).pathname);
    try {
      writeFileSync(
        join(dir, "key.ts"),
        'export const messageKey = "workspace.approvals.httpTargetInvalid";',
      );
      writeFileSync(
        join(dir, "other.ts"),
        'export const messageKey = "workspace.mcpChanges.loadFailed";',
      );
      writeFileSync(join(dir, "barrel.ts"), 'export { messageKey } from "./key";');
      writeFileSync(
        join(dir, "finite.ts"),
        'declare const condition: boolean; export const messageKey = condition ? "workspace.approvals.httpTargetInvalid" : "workspace.mcpChanges.loadFailed";',
      );
      const caller = new URL("../features/settings/mcp-change-approvals.tsx", import.meta.url)
        .pathname;
      const original = readFileSync(caller, "utf8");
      const entry = copy.find(
        (item) =>
          item.catalog === "cockpit" &&
          item.locale === locale &&
          item.key === "workspace.approvals.httpTargetInvalid",
      )!;
      for (const module of ["key", "barrel", "finite", "other"])
        for (const supplied of [false, true]) {
          const source =
            `import { messageKey } from "${dir}/${module}";
` +
            original.replace(
              't("workspace.mcpChanges.loadFailed")',
              supplied ? 't(messageKey, {origin: "https://fixture.invalid"})' : "t(messageKey)",
            );
          const uses = substitutionUses(source, caller);
          const displayed = renderedGlossaryText(
            entry,
            new Map([[entry.key, [{ origin: " " }, ...(uses.get(entry.key) ?? [])]]]),
          );
          const expected = module !== "other" && !supplied;
          expect(displayed.includes("{origin}")).toBe(expected);
          expect(violations([{ ...entry, key: "visible.fixture", text: displayed }], "R8")).toEqual(
            expected ? [JSON.stringify(["cockpit", locale, "visible.fixture", "origin"])] : [],
          );
        }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

test("R8 retains finite parameter types and aliases per call", () => {
  const uses = substitutionUses(`
    import { useI18n } from "@/lib/i18n-context";
    type Key = "one" | "two";
    type Alias = Key;
    function Demo(key: Alias) {
      const { t: translate } = useI18n();
      const alias = key;
      translate(alias);
      translate(key, {origin: "example.test"});
      translate("control");
    }
  `);
  expect([...uses]).toEqual([
    ["one", [{}, { origin: " " }]],
    ["two", [{}, { origin: " " }]],
    ["control", [{}]],
  ]);
});

test("R8 specializes broad array and property forwarders from their values", () => {
  const uses = substitutionUses(`
    import { useI18n } from "@/lib/i18n-context";
    import type { TranslationKey } from "@/lib/i18n";
    const { t } = useI18n();
    function errors(keys: readonly TranslationKey[]) { return keys.map(key => t(key)); }
    function values(): TranslationKey[] {
      const result: TranslationKey[] = [];
      result.push("workspace.approvals.httpTargetInvalid");
      return result;
    }
    errors(values());
    const items: {labelKey: TranslationKey}[] = [{labelKey: "nav.chat"}];
    function select() { return items.find(item => condition); }
    const nav = select();
    t(nav.labelKey);
  `);
  expect([...uses]).toEqual([
    ["workspace.approvals.httpTargetInvalid", [{}]],
    ["nav.chat", [{}]],
  ]);
});

test("R8 traces real admin and dock producers without catalog-wide false uses", () => {
  const dockPath = new URL("../app/shell-dock.tsx", import.meta.url).pathname;
  const dock = substitutionUses(readFileSync(dockPath, "utf8"), dockPath);
  expect(dock.get("nav.chat")).toEqual([{}]);
  expect(dock.has("workspace.approvals.httpTargetInvalid")).toBe(false);
  const clean = productionSubstitutionUses();
  expect(clean.get("apps.error.appId")).toContainEqual({});
  expect(clean.get("nav.chat")).toContainEqual({});
  expect(clean.get("workspace.approvals.httpTargetInvalid")).not.toContainEqual({});
  const changed = productionSubstitutionUses((path) => {
    const source = readFileSync(new URL(path, import.meta.url), "utf8");
    return path.endsWith("/app-settings-dialog.tsx")
      ? source.replace(
          "dialogError(tried, errors, save.error, t)",
          'dialogError(tried, ["workspace.approvals.httpTargetInvalid"], save.error, t)',
        )
      : source;
  });
  for (const locale of ["de", "en"]) {
    const entry = copy.find(
      (item) =>
        item.catalog === "cockpit" &&
        item.locale === locale &&
        item.key === "workspace.approvals.httpTargetInvalid",
    )!;
    expect(renderedGlossaryText(entry, clean)).not.toContain("{origin}");
    expect(renderedGlossaryText(entry, changed)).toContain("{origin}");
  }
});

test("R8 finite settings parameters keep missing and supplied calls distinct in both locales", () => {
  const caller = new URL("../features/settings/mcp-change-approvals.tsx", import.meta.url).pathname;
  const original = readFileSync(caller, "utf8");
  for (const supplied of [false, true]) {
    const source = original
      .replace(
        "const { t } = useI18n();",
        `const { t } = useI18n();
      type Key = "workspace.approvals.httpTargetInvalid" | "workspace.mcpChanges.loadFailed";
      const message = (key: Key) => t(key${supplied ? ', {origin: "https://fixture.invalid"}' : ""});`,
      )
      .replace(
        't("workspace.mcpChanges.loadFailed")',
        'message(tenant ? "workspace.approvals.httpTargetInvalid" : "workspace.mcpChanges.loadFailed")',
      );
    const uses = substitutionUses(source, caller);
    for (const locale of ["de", "en"]) {
      const entry = copy.find(
        (item) =>
          item.catalog === "cockpit" &&
          item.locale === locale &&
          item.key === "workspace.approvals.httpTargetInvalid",
      )!;
      const displayed = renderedGlossaryText(entry, uses);
      expect(displayed.includes("{origin}")).toBe(!supplied);
      expect(violations([{ ...entry, key: "visible.fixture", text: displayed }], "R8")).toEqual(
        supplied ? [] : [JSON.stringify(["cockpit", locale, "visible.fixture", "origin"])],
      );
    }
  }
});

test("R8 destructured settings parameters keep missing and supplied calls distinct in both locales", () => {
  const caller = new URL("../features/settings/mcp-change-approvals.tsx", import.meta.url).pathname;
  const original = readFileSync(caller, "utf8");
  for (const supplied of [false, true]) {
    const source = original
      .replace(
        "const { t } = useI18n();",
        `const { t } = useI18n();
      type Key = "workspace.approvals.httpTargetInvalid" | "workspace.mcpChanges.loadFailed";
      const message = ({ key }: { key: Key }) => t(key${supplied ? ', {origin: "https://fixture.invalid"}' : ""});
      const key: Key = tenant ? "workspace.approvals.httpTargetInvalid" : "workspace.mcpChanges.loadFailed";`,
      )
      .replace('t("workspace.mcpChanges.loadFailed")', "message({ key })");
    const uses = substitutionUses(source, caller);
    for (const locale of ["de", "en"]) {
      const entry = copy.find(
        (item) =>
          item.catalog === "cockpit" &&
          item.locale === locale &&
          item.key === "workspace.approvals.httpTargetInvalid",
      )!;
      const displayed = renderedGlossaryText(entry, uses);
      expect(displayed.includes("{origin}")).toBe(!supplied);
      expect(violations([{ ...entry, key: "visible.fixture", text: displayed }], "R8")).toEqual(
        supplied ? [] : [JSON.stringify(["cockpit", locale, "visible.fixture", "origin"])],
      );
    }
  }
});

test("R8 projects nested parameter bindings without expanding broad annotations", () => {
  const uses = substitutionUses(`
    import { useI18n } from "@/lib/i18n-context";
    import type { TranslationKey } from "@/lib/i18n";
    const { t } = useI18n();
    function message({ payload: { key: renamed } }: { payload: { key: TranslationKey } }) {
      t(renamed);
      t(renamed, { origin: "example.test" });
    }
    const key = "workspace.approvals.httpTargetInvalid";
    message({ payload: { key } });
  `);
  expect([...uses]).toEqual([["workspace.approvals.httpTargetInvalid", [{}, { origin: " " }]]]);
});

test("R8 retains uncalled narrow destructured parameter alternatives", () => {
  const uses = substitutionUses(`
    import { useI18n } from "@/lib/i18n-context";
    function message({ key }: { key: "one" | "two" }) {
      const { t } = useI18n();
      t(key);
      t(key, { origin: "example.test" });
    }
  `);
  expect([...uses]).toEqual([
    ["one", [{}, { origin: " " }]],
    ["two", [{}, { origin: " " }]],
  ]);
});

test("R8 projects JSX parameter props from actual producers", () => {
  const uses = substitutionUses(`
    import { useI18n } from "@/lib/i18n-context";
    import type { TranslationKey } from "@/lib/i18n";
    function Message({ keyName }: { keyName: TranslationKey }) {
      const { t } = useI18n();
      return t(keyName);
    }
    const keyName = "workspace.approvals.httpTargetInvalid";
    const view = <Message keyName={keyName} />;
  `);
  expect([...uses]).toEqual([["workspace.approvals.httpTargetInvalid", [{}]]]);
});

for (const scalar of [false, true])
  test(`R8 ${scalar ? "scalar" : "binding"} defaults apply only to omitted or undefined settings keys`, () => {
    const caller = new URL("../features/settings/mcp-change-approvals.tsx", import.meta.url)
      .pathname;
    const original = readFileSync(caller, "utf8");
    for (const argument of scalar
      ? [
          "",
          "undefined",
          "...([] as const)",
          "...empty()",
          "...mixed()",
          "select()",
          "bareSelect()",
          "implicitSelect()",
          "alternateComputed.value",
          "alternateSpread.value",
          "selected",
          "selectedAlias",
          "selectedObject.value",
          "alternateObject.value",
          "unknownObject.value",
          'tenant === "other" ? "workspace.mcpChanges.loadFailed" : undefined',
          "...returnedUndefined()",
          "...alternate()",
          "...([undefined] as const)",
          '...(["workspace.mcpChanges.loadFailed"] as const)',
          '"workspace.approvals.httpTargetInvalid"',
          '"workspace.mcpChanges.loadFailed"',
        ]
      : [
          "",
          "undefined",
          "{}",
          "{ key: undefined }",
          '{ key: "workspace.mcpChanges.loadFailed" }',
        ]) {
      for (const supplied of [false, true]) {
        const source = original
          .replace(
            "const { t } = useI18n();",
            `const { t } = useI18n();
        const select = (): "workspace.mcpChanges.loadFailed" | undefined =>
          tenant === "other" ? "workspace.mcpChanges.loadFailed" : undefined;
        const selected = tenant === "other" ? "workspace.mcpChanges.loadFailed" : undefined;
        const bareSelect = (): "workspace.mcpChanges.loadFailed" | undefined => {
          if (tenant !== "other") return;
          return "workspace.mcpChanges.loadFailed";
        };
        const implicitSelect = (): "workspace.mcpChanges.loadFailed" | undefined => {
          if (tenant === "other") return "workspace.mcpChanges.loadFailed";
        };
        const field = "value";
        const alternateComputed = { value: selected, ...{ [field]: "workspace.mcpChanges.loadFailed" as const } };
        const alternateSpread = { value: selected, ...{ value: "workspace.mcpChanges.loadFailed" as const } };
        const selectedAlias = selected;
        const selectedObject = { value: selected } as const;
        const alternateObject = { value: "workspace.mcpChanges.loadFailed" } as const;
        const unknownObject = { value: tenant as string };
        const mixed = (): readonly ["workspace.mcpChanges.loadFailed" | undefined] =>
          [tenant === "other" ? "workspace.mcpChanges.loadFailed" : undefined];
        const empty = (): readonly [] => [];
        const returnedUndefined = (): readonly [undefined] => [undefined];
        const alternate = (): readonly ["workspace.mcpChanges.loadFailed"] => ["workspace.mcpChanges.loadFailed"];
        type MessageKey = "workspace.approvals.httpTargetInvalid" | "workspace.mcpChanges.loadFailed";
        const message = (${
          scalar
            ? 'key: MessageKey = "workspace.approvals.httpTargetInvalid"'
            : '{ key = "workspace.approvals.httpTargetInvalid" }: {key?: MessageKey} = {}'
        }) =>
          t(key${supplied ? ', { origin: "https://fixture.invalid" }' : ""});`,
          )
          .replace('t("workspace.mcpChanges.loadFailed")', `message(${argument})`);
        const uses = substitutionUses(source, caller);
        const usesDefault =
          (!argument.includes("loadFailed") || argument.includes("tenant")) &&
          !argument.includes("alternate") &&
          !argument.includes("unknown");
        expect(uses.get("workspace.approvals.httpTargetInvalid")).toEqual(
          usesDefault ? [supplied ? { origin: " " } : {}] : undefined,
        );
        if (
          argument === "...mixed()" ||
          argument === "select()" ||
          argument === "bareSelect()" ||
          argument === "implicitSelect()" ||
          argument.startsWith("selected") ||
          argument.includes("tenant")
        )
          expect(uses.get("workspace.mcpChanges.loadFailed")).toEqual([
            supplied ? { origin: " " } : {},
          ]);
        for (const locale of ["de", "en"]) {
          const entry = copy.find(
            (item) =>
              item.catalog === "cockpit" &&
              item.locale === locale &&
              item.key === "workspace.approvals.httpTargetInvalid",
          )!;
          if (usesDefault)
            expect(renderedGlossaryText(entry, uses).includes("{origin}")).toBe(!supplied);
        }
      }
    }
  });
