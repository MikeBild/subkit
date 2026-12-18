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
test("R8 keeps static coverage for settings translation sites outside the executed branches", () => {
  const source = original.replace(
    't("workspace.approvalClasses.loadFailed")',
    '(tenant === "unexercised" ? t("workspace.approvals.httpTargetInvalid") : t("workspace.approvalClasses.loadFailed"))',
  );
  const uses = productionSubstitutionUses((file) =>
    file === path ? source : readFileSync(new URL(file, import.meta.url), "utf8"),
  );
  expect(uses.get("workspace.approvals.httpTargetInvalid")).toContainEqual({});
});

for (const helper of [false, true])
  test(`R8 retains unsampled alternatives at an observed call: helper=${helper}`, () => {
    for (const supplied of [false, true]) {
      const values = supplied ? ', { origin: "https://fixture.invalid" }' : "";
      const source = helper
        ? original
            .replace(
              "const { t } = useI18n();",
              `const { t } = useI18n();
          const selected = tenant === "third" ? undefined : "workspace.approvalClasses.loadFailed" as const;
          const message = (key = "workspace.approvals.httpTargetInvalid") => t(key${values});`,
            )
            .replace('t("workspace.approvalClasses.loadFailed")', "message(selected)")
        : original.replace(
            't("workspace.approvalClasses.loadFailed")',
            `t(tenant === "origin-missing" ? "workspace.approvals.httpTargetInvalid" : "workspace.approvalClasses.loadFailed"${values})`,
          );
      const sampled = settingsRuntimeRender(source);
      expect(sampled.uses.has("workspace.approvals.httpTargetInvalid")).toBe(false);
      const actual = settingsRuntimeRender(source, [helper ? "third" : "origin-missing"]);
      for (const render of actual.renders) expect(render.html.includes("{origin}")).toBe(!supplied);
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
