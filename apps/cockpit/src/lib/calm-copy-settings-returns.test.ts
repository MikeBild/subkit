import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  productionSubstitutionUses,
  renderedGlossaryText,
} from "./calm-copy-substitutions.test-support";
import { settingsRuntimeRender } from "./calm-settings-runtime.test-support";
import { CATALOGS } from "./i18n";

const path = "../features/settings/approval-classes.tsx";
const original = readFileSync(new URL(path, import.meta.url), "utf8");
for (const [name, selection, expression, missing] of [
  [
    "nullish",
    'const selected = tenant === "other" ? "workspace.approvalClasses.loadFailed" as const : null;',
    "selected ?? undefined",
    true,
  ],
  [
    "finally",
    'const select = () => { try { if (tenant !== "other") return; } finally { return "workspace.approvalClasses.loadFailed" as const; } };',
    "select()",
    false,
  ],
] as const) {
  test(`R8 executes the real settings failure path: ${name}`, () => {
    for (const supplied of [false, true]) {
      const source = original
        .replace(
          "const { t } = useI18n();",
          `const { t } = useI18n();
        ${selection}
        const message = (key = "workspace.approvals.httpTargetInvalid") => t(key${supplied ? ', { origin: "https://fixture.invalid" }' : ""});`,
        )
        .replace('t("workspace.approvalClasses.loadFailed")', `message(${expression})`);
      const { renders } = settingsRuntimeRender(source);
      for (const rendered of renders) {
        expect(rendered.html.includes("{origin}")).toBe(
          missing && !supplied && rendered.tenant === "fixture",
        );
        if (!missing || rendered.tenant === "other")
          expect(rendered.html).toContain(
            CATALOGS[rendered.locale]["workspace.approvalClasses.loadFailed"],
          );
        if (missing && supplied && rendered.tenant === "fixture")
          expect(rendered.html).toContain("https://fixture.invalid");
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
        ).toBe(missing && !supplied);
    }
  }, 120000);
}
