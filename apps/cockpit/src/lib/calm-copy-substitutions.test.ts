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
  for (const method of [false, true, "alias", "direct"])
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
                method === "direct"
                  ? "const translate = useI18n().t;"
                  : method === "alias"
                    ? "const { t: translate } = useI18n();"
                    : method
                      ? "const i18n = useI18n(); const { t } = i18n;"
                      : "const { t } = useI18n();",
              )
              .replace(
                't("workspace.mcpChanges.loadFailed")',
                method === "alias" || method === "direct"
                  ? 'translate("workspace.approvals.httpTargetInvalid")'
                  : method
                    ? 'i18n.t("workspace.approvals.httpTargetInvalid")'
                    : 't("workspace.approvals.httpTargetInvalid")',
              )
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
    'const i18n = useI18n(); i18n.t("fixture", { origin: url }); i18n.t("fixture");',
  );
  expect(
    renderedGlossaryText({ catalog: "cockpit", key: "fixture", text: "{origin} MCP" }, uses),
  ).toBe("  MCP\n{origin} MCP");
});

test("R8 follows a destructured context alias with supplied and bare calls separately", () => {
  const uses = substitutionUses(
    'const context = useI18n(); const { t: translate } = context; translate("fixture", { origin: url }); translate("fixture");',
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
      binding + ' translate("fixture", { origin: url }); translate("fixture");',
    );
    expect(
      renderedGlossaryText({ catalog: "cockpit", key: "fixture", text: "{origin} MCP" }, uses),
    ).toBe("  MCP\n{origin} MCP");
  });

test("R8 resolves local aliases without confusing another scope's binding", () => {
  const uses = substitutionUses(`
    function visible() { const translate = useI18n().t; const next = translate; next("fixture"); }
    function unrelated() { const translate = unrelatedFunction; translate("fixture", {origin: url}); }
  `);
  expect(uses.get("fixture")).toEqual([{}]);
});
