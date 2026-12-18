import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { copy, violations } from "./calm-copy.test-support";
import {
  productionSubstitutionUses,
  renderedGlossaryText,
  substitutionUses,
} from "./calm-copy-substitutions.test-support";
import { settingsRuntimeUses } from "./calm-settings-runtime.test-support";

const caller = "../features/settings/approval-classes.tsx";
const original = readFileSync(new URL(caller, import.meta.url), "utf8");
const baseline = productionSubstitutionUses();
const callerUses = (source: string) => {
  const uses = substitutionUses(source, resolve(import.meta.dir, caller));
  for (const [key, values] of settingsRuntimeUses(source))
    uses.set(key, [...(uses.get(key) ?? []), ...values]);
  return uses;
};
const originalUses = callerUses(original);
const combined = (source: string, runtime = false) => {
  const local = runtime
    ? callerUses(source)
    : substitutionUses(source, resolve(import.meta.dir, caller));
  const result = new Map(baseline);
  for (const key of new Set([...originalUses.keys(), ...local.keys()])) {
    const remaining = [...(baseline.get(key) ?? [])];
    for (const removed of originalUses.get(key) ?? []) {
      const index = remaining.findIndex((use) => JSON.stringify(use) === JSON.stringify(removed));
      expect(index).toBeGreaterThanOrEqual(0);
      remaining.splice(index, 1);
    }
    const values = [...remaining, ...(local.get(key) ?? [])];
    if (values.length) result.set(key, values);
    else result.delete(key);
  }
  return result;
};
const canonical = (uses: Map<string, Record<string, string>[]>) =>
  [...uses]
    .map(([key, values]) => [key, values.map((value) => JSON.stringify(value)).sort()] as const)
    .sort(([a], [b]) => a.localeCompare(b));

test("caller-rooted analysis equals full production scans for missing and supplied values", () => {
  for (const supplied of [false, true]) {
    const source = original.replace(
      't("workspace.approvalClasses.loadFailed")',
      supplied
        ? 't("workspace.approvals.httpTargetInvalid", { origin: "fixture" })'
        : 't("workspace.approvals.httpTargetInvalid")',
    );
    const full = productionSubstitutionUses((path) =>
      path === caller ? source : readFileSync(new URL(path, import.meta.url), "utf8"),
    );
    expect(canonical(combined(source, true))).toEqual(canonical(full));
  }
});

for (const modulePath of ["@/lib/i18n-context", "../../lib/i18n-context"])
  for (const namespace of [false, true, "bracket", "constant", "conditional"])
    test(`R8 resolves the real caller module: ${modulePath} namespace=${namespace}`, () => {
      const usesFor = (supplied: boolean) =>
        combined(
          original
            .replace(
              'import { useI18n } from "@/lib/i18n-context"',
              namespace
                ? `import * as CopyContext from "${modulePath}"`
                : `import { useI18n as useCopy } from "${modulePath}"`,
            )
            .replaceAll("useI18n()", "useCopy()")
            .replace("const { t } = useCopy();", "const translate = useCopy().t;")
            .replace(
              't("workspace.approvalClasses.loadFailed")',
              supplied
                ? 'translate("workspace.approvals.httpTargetInvalid", { origin: "https://fixture.invalid" })'
                : 'translate("workspace.approvals.httpTargetInvalid")',
            )
            .replaceAll(
              "useCopy()",
              namespace === "bracket" || namespace === "constant" || namespace === "conditional"
                ? 'CopyContext["useI18n"]()'
                : namespace
                  ? "CopyContext.useI18n()"
                  : "useCopy()",
            )
            .replace(
              "const translate =",
              namespace === "conditional"
                ? 'const messageKey = tenant ? "workspace.approvals.httpTargetInvalid" : "workspace.approvalClasses.loadFailed"; const translate ='
                : namespace === "constant"
                  ? 'const messageKey = "workspace.approvals.httpTargetInvalid"; const translate ='
                  : "const translate =",
            )
            .replaceAll(
              'translate("workspace.approvals.httpTargetInvalid"',
              namespace === "constant" || namespace === "conditional"
                ? "translate(messageKey"
                : 'translate("workspace.approvals.httpTargetInvalid"',
            ),
        );
      const suppliedUses = usesFor(true);
      const bareUses = usesFor(false);
      for (const locale of ["de", "en"]) {
        const entry = copy.find(
          (item) =>
            item.catalog === "cockpit" &&
            item.locale === locale &&
            item.key === "workspace.approvals.httpTargetInvalid",
        )!;
        const clean = renderedGlossaryText(entry, suppliedUses);
        expect(clean).not.toContain("{origin}");
        expect(violations([{ ...entry, key: "visible.fixture", text: clean }], "R8")).toEqual([]);
        const displayed = renderedGlossaryText(entry, bareUses);
        expect(displayed).toContain("{origin}");
        expect(violations([{ ...entry, key: "visible.fixture", text: displayed }], "R8")).toEqual([
          JSON.stringify(["cockpit", locale, "visible.fixture", "origin"]),
        ]);
      }
    });
