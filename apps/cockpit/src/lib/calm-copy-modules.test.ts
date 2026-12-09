import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { copy, violations } from "./calm-copy.test-support";
import {
  productionSubstitutionUses,
  renderedGlossaryText,
} from "./calm-copy-substitutions.test-support";

for (const modulePath of ["@/lib/i18n-context", "../../lib/i18n-context"])
  for (const namespace of [false, true, "bracket", "constant", "conditional"])
    test(`R8 resolves the real caller module: ${modulePath} namespace=${namespace}`, () => {
      const usesFor = (supplied: boolean) =>
        productionSubstitutionUses((path) => {
          const source = readFileSync(new URL(path, import.meta.url), "utf8");
          if (!path.endsWith("/mcp-change-approvals.tsx")) return source;
          return source
            .replace(
              'import { useI18n } from "@/lib/i18n-context"',
              namespace
                ? `import * as CopyContext from "${modulePath}"`
                : `import { useI18n as useCopy } from "${modulePath}"`,
            )
            .replaceAll("useI18n()", "useCopy()")
            .replace("const { t } = useCopy();", "const translate = useCopy().t;")
            .replace(
              't("workspace.mcpChanges.loadFailed")',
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
                ? 'const messageKey = tenant ? "workspace.approvals.httpTargetInvalid" : "workspace.mcpChanges.loadFailed"; const translate ='
                : namespace === "constant"
                  ? 'const messageKey = "workspace.approvals.httpTargetInvalid"; const translate ='
                  : "const translate =",
            )
            .replaceAll(
              'translate("workspace.approvals.httpTargetInvalid"',
              namespace === "constant" || namespace === "conditional"
                ? "translate(messageKey"
                : 'translate("workspace.approvals.httpTargetInvalid"',
            );
        });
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
