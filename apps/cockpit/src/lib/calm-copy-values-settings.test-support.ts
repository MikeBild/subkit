import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  productionSubstitutionUses,
  renderedGlossaryText,
} from "./calm-copy-substitutions.test-support";
import { settingsRuntimeRender } from "./calm-settings-runtime.test-support";
import { CATALOGS } from "./i18n";

export function settingsValuesTests(forms: readonly string[]) {
  for (const form of forms)
    test(`R8 Settings values retain unsampled missing substitutions: form=${form}`, () => {
      const path = "../features/settings/approval-classes.tsx";
      const original = readFileSync(new URL(path, import.meta.url), "utf8");
      for (const supplied of [false, true]) {
        const expression = supplied
          ? '({ origin: "https://fixture.invalid" })'
          : 'tenant === "origin-missing" ? {} : { origin: "https://fixture.invalid" }';
        const source = original
          .replace(
            "const { t } = useI18n();",
            `const { t } = useI18n();
          const selected: { values: Record<string, string> } = { values: ${expression} };
          ${form === "tuple" ? `const [values]: readonly [Record<string, string>] = [${expression}] as const;` : form === "destructured" ? "const { values } = selected;" : `const values = (): Record<string, string> => ${expression};`}
          ${form === "forwarded" ? 'const message = (values: Record<string, string>) => t("workspace.approvals.httpTargetInvalid", values);' : ""}`,
          )
          .replace(
            't("workspace.approvalClasses.loadFailed")',
            form === "forwarded"
              ? `message(${expression})`
              : `t("workspace.approvals.httpTargetInvalid", ${form === "inline" ? expression : form === "property" ? "selected.values" : form === "destructured" || form === "tuple" ? "values" : "values()"})`,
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
}
