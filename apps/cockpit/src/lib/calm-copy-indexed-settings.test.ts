import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  productionSubstitutionUses,
  renderedGlossaryText,
} from "./calm-copy-substitutions.test-support";
import { settingsRuntimeRender } from "./calm-settings-runtime.test-support";
import { CATALOGS } from "./i18n";

for (const form of ["indexed", "correlated"])
  test(`R8 Settings preserves feasible missing and supplied alternatives: ${form}`, () => {
    const path = "../features/settings/approval-classes.tsx";
    const original = readFileSync(new URL(path, import.meta.url), "utf8");
    for (const supplied of [false, true]) {
      const expression = supplied ? '{origin:"https://fixture.invalid"}' : "{}";
      const source = original
        .replace(
          "const { t } = useI18n();",
          `const { t } = useI18n();
        const invalid = tenant === "origin-missing";
        const values: readonly [Record<string,string>] = [invalid ? ${expression} : {origin:"https://fixture.invalid"}] as const;`,
        )
        .replace(
          't("workspace.approvalClasses.loadFailed")',
          form === "indexed"
            ? 't("workspace.approvals.httpTargetInvalid", values[0])'
            : `t(invalid ? "workspace.approvals.httpTargetInvalid" : "workspace.approvalClasses.loadFailed", invalid ? ${expression} : {})`,
        );
      const runtime = settingsRuntimeRender(source, ["fixture", "other", "origin-missing"]);
      for (const render of runtime.renders) {
        expect(render.html.includes("{origin}")).toBe(
          render.tenant === "origin-missing" && !supplied,
        );
        if (form === "correlated" && render.tenant !== "origin-missing")
          expect(render.html).toContain(
            CATALOGS[render.locale]["workspace.approvalClasses.loadFailed"],
          );
        else if (render.tenant !== "origin-missing" || supplied)
          expect(render.html).toContain("https://fixture.invalid");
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
