import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import ts from "typescript";
import {
  productionSubstitutionUses,
  renderedGlossaryText,
  substitutionUses,
} from "./calm-copy-substitutions.test-support";
import { settingsRuntimeRender } from "./calm-settings-runtime.test-support";
import { CATALOGS } from "./i18n";

for (const expression of [
  't(...([branch ? "missing" : "other"] as const))',
  't(...[], ...[branch ? "missing" : "other"], ...[values])',
  't("missing", values)',
  't("missing", alias)',
  't("missing", branch ? values : {})',
  't("missing", { ...values })',
  't("missing", { ...(branch ? values : {}) })',
  't(...(branch ? ["missing", values] as const : ["other"] as const))',
  "t(...args)",
  "t(...returned())",
  "t(...blocked())",
  "t(...forwarded())",
  "t(...overridden())",
  't("missing", returnedValues())',
  't("missing", blockedValues())',
  't("missing", forwardedValues())',
  't("missing", overriddenValues())',
  't("missing", { ...returnedValues() })',
  "t(...pairedValues())",
  't("missing", selected.values)',
  't("missing", selected["values"])',
  't("missing", selected[valueKey])',
  't("missing", nested.selected.values)',
  't("missing", container().values)',
  't("missing", overwritten.values)',
  't("missing", optional.values)',
  't(...(branch ? ["missing", missingContainer.values] as const : ["other", suppliedContainer.values] as const))',
])
  test(`R8 translator argument pairs match executed tuples and objects: ${expression}`, () => {
    const declarations = `
      const values: Record<string, string> = { origin: "url" };
      const alias = values;
      const selected: { values: Record<string, string> } = { values: branch ? {} : values };
      const valueKey = "values" as const;
      const nested = { selected };
      const missingContainer: { values: Record<string, string> } = { values: {} };
      const suppliedContainer: { values: Record<string, string> } = { values };
      const container = (): { values: Record<string, string> } => selected;
      const overwritten = { values: {}, ...{ [valueKey]: values } };
      const optional = { values, ...(branch ? { values: {} } : {}) };
      const args = branch ? ["missing", values] as const : ["other"] as const;
      const returned = (): ["missing" | "other", Record<string, string>] =>
        branch ? ["missing", {}] : ["other", values];
      function blocked(): ["missing" | "other", Record<string, string>] {
        if (branch) return ["missing", {}];
        return ["other", values];
      }
      const returnedValues = (): Record<string, string> => branch ? {} : values;
      function blockedValues(): Record<string, string> {
        if (branch) return {};
        return values;
      }
      const forwardedValues = () => returnedValues();
      const overriddenValues = (): Record<string, string> => {
        try { return {}; }
        finally { return values; }
      };
      const emptyValues = (): Record<string, string> => ({});
      const suppliedValues = (): Record<string, string> => values;
      const pairedValues = (): ["missing" | "other", Record<string, string>] =>
        branch ? ["missing", emptyValues()] : ["other", suppliedValues()];
      const forwarded = () => returned();
      const overridden = (): ["missing" | "other", Record<string, string>] => {
        try { return ["missing", {}]; }
        finally { return ["other", values]; }
      };
    `;
    const executed = new Set<string>();
    for (const branch of [true, false])
      new Function("t", "branch", ts.transpile(declarations + expression))(
        (key: string, values = {}) =>
          executed.add(JSON.stringify([key, Object.keys(values).sort()])),
        branch,
      );
    const uses = substitutionUses(`declare const branch: boolean; ${declarations} ${expression}`);
    expect(
      new Set(
        [...uses].flatMap(([key, uses]) =>
          uses.map((values) => JSON.stringify([key, Object.keys(values).sort()])),
        ),
      ),
    ).toEqual(executed);
  });

test("R8 unresolved values are not recorded as a proven empty substitution object", () => {
  const uses = substitutionUses(
    'declare const values: Record<string, string>; declare const objects: Record<string, Record<string, string>>; t("unknown", values); t("unknownProperty", objects.values); declare const untyped: any; t("untypedProperty", untyped.values); t("empty", {});',
  );
  expect(uses.has("unknown")).toBe(false);
  expect(uses.has("unknownProperty")).toBe(false);
  expect(uses.has("untypedProperty")).toBe(false);
  expect(uses.get("empty")).toEqual([{}]);
});

for (const spread of [false, true])
  test(`R8 real Settings translator arguments retain unsampled keys and supplied values: spread=${spread}`, () => {
    const path = "../features/settings/mcp-change-approvals.tsx";
    const original = readFileSync(new URL(path, import.meta.url), "utf8");
    for (const supplied of [false, true]) {
      const key = spread
        ? 'tenant === "origin-missing" ? "workspace.approvals.httpTargetInvalid" : "workspace.mcpChanges.loadFailed"'
        : '"workspace.approvals.httpTargetInvalid"';
      const args = `${key}${supplied ? ", substitutions" : ""}`;
      const source = original
        .replace(
          "const { t } = useI18n();",
          `const { t } = useI18n(); const substitutions = { origin: "https://fixture.invalid" };`,
        )
        .replace(
          't("workspace.mcpChanges.loadFailed")',
          spread ? `t(...([${args}] as const))` : `t(${args})`,
        );
      const runtime = settingsRuntimeRender(source, ["fixture", "other", "origin-missing"]);
      for (const render of runtime.renders) {
        const selected = !spread || render.tenant === "origin-missing";
        expect(render.html.includes("{origin}")).toBe(selected && !supplied);
        if (selected && supplied) expect(render.html).toContain("https://fixture.invalid");
        if (!selected)
          expect(render.html).toContain(CATALOGS[render.locale]["workspace.mcpChanges.loadFailed"]);
      }
      const uses = productionSubstitutionUses((file) =>
        file === path ? source : readFileSync(new URL(file, import.meta.url), "utf8"),
      );
      for (const locale of ["de", "en"] as const)
        expect(
          renderedGlossaryText(
            {
              catalog: "cockpit",
              key: "workspace.approvals.httpTargetInvalid",
              text: CATALOGS[locale]["workspace.approvals.httpTargetInvalid"],
            },
            uses,
          ).includes("{origin}"),
        ).toBe(!supplied);
    }
  }, 120000);

for (const inline of [false, true])
  test(`R8 returned Settings tuples preserve concrete paired alternatives: inline=${inline}`, () => {
    const path = "../features/settings/mcp-change-approvals.tsx";
    const original = readFileSync(new URL(path, import.meta.url), "utf8");
    for (const supplied of [false, true]) {
      const values = supplied ? '{ origin: "https://fixture.invalid" }' : "{}";
      const source = original
        .replace(
          "const { t } = useI18n();",
          `const { t } = useI18n();
          const args = (): [
            "workspace.approvals.httpTargetInvalid" | "workspace.mcpChanges.loadFailed",
            Record<string, string>,
          ] => tenant === "origin-missing"
            ? ["workspace.approvals.httpTargetInvalid", ${values}]
            : ["workspace.mcpChanges.loadFailed", { origin: "https://fixture.invalid" }];`,
        )
        .replace(
          't("workspace.mcpChanges.loadFailed")',
          inline
            ? `tenant === "origin-missing"
              ? t("workspace.approvals.httpTargetInvalid", ${values})
              : t("workspace.mcpChanges.loadFailed", { origin: "https://fixture.invalid" })`
            : "t(...args())",
        );
      const runtime = settingsRuntimeRender(source, ["fixture", "other", "origin-missing"]);
      for (const render of runtime.renders) {
        const selected = render.tenant === "origin-missing";
        expect(render.html.includes("{origin}")).toBe(selected && !supplied);
        if (selected && supplied) expect(render.html).toContain("https://fixture.invalid");
        if (!selected)
          expect(render.html).toContain(CATALOGS[render.locale]["workspace.mcpChanges.loadFailed"]);
      }
      const uses = productionSubstitutionUses((file) =>
        file === path ? source : readFileSync(new URL(file, import.meta.url), "utf8"),
      );
      for (const locale of ["de", "en"] as const)
        expect(
          renderedGlossaryText(
            {
              catalog: "cockpit",
              key: "workspace.approvals.httpTargetInvalid",
              text: CATALOGS[locale]["workspace.approvals.httpTargetInvalid"],
            },
            uses,
          ).includes("{origin}"),
        ).toBe(!supplied);
    }
  }, 120000);

for (const form of ["returned", "inline", "property"])
  test(`R8 Settings values retain unsampled missing substitutions: form=${form}`, () => {
    const path = "../features/settings/mcp-change-approvals.tsx";
    const original = readFileSync(new URL(path, import.meta.url), "utf8");
    for (const supplied of [false, true]) {
      const expression = supplied
        ? '({ origin: "https://fixture.invalid" })'
        : 'tenant === "origin-missing" ? {} : { origin: "https://fixture.invalid" }';
      const source = original
        .replace(
          "const { t } = useI18n();",
          `const { t } = useI18n();
          const values = (): Record<string, string> => ${expression};
          const selected: { values: Record<string, string> } = { values: ${expression} };`,
        )
        .replace(
          't("workspace.mcpChanges.loadFailed")',
          `t("workspace.approvals.httpTargetInvalid", ${form === "inline" ? expression : form === "property" ? "selected.values" : "values()"})`,
        );
      const runtime = settingsRuntimeRender(source, ["fixture", "other", "origin-missing"]);
      for (const render of runtime.renders) {
        const missing = render.tenant === "origin-missing" && !supplied;
        expect(render.html.includes("{origin}")).toBe(missing);
        if (!missing) expect(render.html).toContain("https://fixture.invalid");
      }
      const uses = productionSubstitutionUses((file) =>
        file === path ? source : readFileSync(new URL(file, import.meta.url), "utf8"),
      );
      for (const locale of ["de", "en"] as const)
        expect(
          renderedGlossaryText(
            {
              catalog: "cockpit",
              key: "workspace.approvals.httpTargetInvalid",
              text: CATALOGS[locale]["workspace.approvals.httpTargetInvalid"],
            },
            uses,
          ).includes("{origin}"),
        ).toBe(!supplied);
    }
  }, 120000);
