import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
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

for (const locale of ["de", "en"])
  for (const method of [false, true, "alias", "direct", "import"])
    test(`R8 scans bare uses in another real component: ${locale}, method=${method}`, () => {
      const entry = copy.find(
        (item) =>
          item.catalog === "cockpit" &&
          item.locale === locale &&
          item.key === "workspace.approvals.httpTargetInvalid",
      )!;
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
      const clean = renderedGlossaryText(entry);
      expect(clean).not.toContain("{origin}");
      const displayed = renderedGlossaryText(entry, uses);
      expect(displayed).toContain("{origin}");
      expect(
        violations([{ ...entry, key: "visible.fixture", text: displayed }], "R8"),
      ).toHaveLength(1);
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

for (const locale of ["de", "en"])
  for (const modulePath of ["@/lib/i18n-context", "../../lib/i18n-context"])
    test(`R8 resolves the real caller module: ${locale} ${modulePath}`, () => {
      const entry = copy.find(
        (item) =>
          item.catalog === "cockpit" &&
          item.locale === locale &&
          item.key === "workspace.approvals.httpTargetInvalid",
      )!;
      const usesFor = (supplied: boolean) =>
        productionSubstitutionUses((path) => {
          const source = readFileSync(new URL(path, import.meta.url), "utf8");
          if (!path.endsWith("/mcp-change-approvals.tsx")) return source;
          return source
            .replace(
              'import { useI18n } from "@/lib/i18n-context"',
              `import { useI18n as useCopy } from "${modulePath}"`,
            )
            .replaceAll("useI18n()", "useCopy()")
            .replace("const { t } = useCopy();", "const translate = useCopy().t;")
            .replace(
              't("workspace.mcpChanges.loadFailed")',
              supplied
                ? 'translate("workspace.approvals.httpTargetInvalid", { origin: "https://fixture.invalid" })'
                : 'translate("workspace.approvals.httpTargetInvalid")',
            );
        });
      const clean = renderedGlossaryText(entry, usesFor(true));
      expect(clean).not.toContain("{origin}");
      expect(violations([{ ...entry, key: "visible.fixture", text: clean }], "R8")).toEqual([]);
      const displayed = renderedGlossaryText(entry, usesFor(false));
      expect(displayed).toContain("{origin}");
      expect(violations([{ ...entry, key: "visible.fixture", text: displayed }], "R8")).toEqual([
        JSON.stringify(["cockpit", locale, "visible.fixture", "origin"]),
      ]);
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
