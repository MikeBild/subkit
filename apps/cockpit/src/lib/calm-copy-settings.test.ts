import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { copy } from "./calm-copy.test-support";
import {
  productionSubstitutionUses,
  renderedGlossaryText,
  substitutionUses,
} from "./calm-copy-substitutions.test-support";
import { settingsRuntimeRender, settingsRuntimeUses } from "./calm-settings-runtime.test-support";
import { CATALOGS } from "./i18n";

const path = "../features/settings/mcp-change-approvals.tsx";
const original = readFileSync(new URL(path, import.meta.url), "utf8");
for (const [name, selection, expression, missing] of [
  [
    "nullish",
    'const selected = tenant === "other" ? "workspace.mcpChanges.loadFailed" as const : null;',
    "selected ?? undefined",
    true,
  ],
  [
    "finally",
    'const select = () => { try { if (tenant !== "other") return; } finally { return "workspace.mcpChanges.loadFailed" as const; } };',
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
        .replace('t("workspace.mcpChanges.loadFailed")', `message(${expression})`);
      const { renders } = settingsRuntimeRender(source);
      for (const rendered of renders) {
        expect(rendered.html.includes("{origin}")).toBe(
          missing && !supplied && rendered.tenant === "fixture",
        );
        if (!missing || rendered.tenant === "other")
          expect(rendered.html).toContain(
            CATALOGS[rendered.locale]["workspace.mcpChanges.loadFailed"],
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
          "nullish ?? undefined",
          "alternateFinally()",
          "alternateComputed.value",
          "alternateSpread.value",
          "selected",
          "selectedAlias",
          "selectedObject.value",
          "selectedSpread.value",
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
        const nullish = tenant === "other" ? "workspace.mcpChanges.loadFailed" as const : null;
        const alternateFinally = () => {
          try { if (tenant !== "other") return; }
          finally { return "workspace.mcpChanges.loadFailed" as const; }
        };
        const field = "value";
        const selectedSpread = { value: undefined, ...(tenant === "other" ? { [field]: "workspace.mcpChanges.loadFailed" as const } : {}) };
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
        const executed = settingsRuntimeUses(
          source,
          argument.includes("unknown") ? ["workspace.mcpChanges.loadFailed"] : undefined,
        );
        const usesDefault =
          (!argument.includes("loadFailed") || argument.includes("tenant")) &&
          !argument.includes("alternate") &&
          !argument.includes("unknown");
        expect(uses.get("workspace.approvals.httpTargetInvalid")).toEqual(
          usesDefault ? [supplied ? { origin: " " } : {}] : undefined,
        );
        expect(executed.get("workspace.approvals.httpTargetInvalid")).toEqual(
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
            expect(renderedGlossaryText(entry, executed).includes("{origin}")).toBe(!supplied);
        }
      }
    }
  });

test("R8 keeps static coverage for settings translation sites outside the executed branches", () => {
  const source = original.replace(
    't("workspace.mcpChanges.loadFailed")',
    '(tenant === "unexercised" ? t("workspace.approvals.httpTargetInvalid") : t("workspace.mcpChanges.loadFailed"))',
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
          const selected = tenant === "third" ? undefined : "workspace.mcpChanges.loadFailed" as const;
          const message = (key = "workspace.approvals.httpTargetInvalid") => t(key${values});`,
            )
            .replace('t("workspace.mcpChanges.loadFailed")', "message(selected)")
        : original.replace(
            't("workspace.mcpChanges.loadFailed")',
            `t(tenant === "origin-missing" ? "workspace.approvals.httpTargetInvalid" : "workspace.mcpChanges.loadFailed"${values})`,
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
