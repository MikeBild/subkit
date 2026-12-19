import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { copy } from "./calm-copy.test-support";
import { renderedGlossaryText, substitutionUses } from "./calm-copy-substitutions.test-support";
import { settingsRuntimeUses } from "./calm-settings-runtime.test-support";

for (const scalar of [false, true])
  test(`R8 ${scalar ? "scalar" : "binding"} defaults apply only to omitted or undefined settings keys`, () => {
    const caller = new URL("../features/settings/approval-classes.tsx", import.meta.url).pathname;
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
          'tenant === "other" ? "workspace.approvalClasses.loadFailed" : undefined',
          "...returnedUndefined()",
          "...alternate()",
          "...([undefined] as const)",
          '...(["workspace.approvalClasses.loadFailed"] as const)',
          '"workspace.approvals.httpTargetInvalid"',
          '"workspace.approvalClasses.loadFailed"',
        ]
      : [
          "",
          "undefined",
          "{}",
          "{ key: undefined }",
          '{ key: "workspace.approvalClasses.loadFailed" }',
        ]) {
      for (const supplied of [false, true]) {
        const source = original
          .replace(
            "const { t } = useI18n();",
            `const { t } = useI18n();
        const select = (): "workspace.approvalClasses.loadFailed" | undefined =>
          tenant === "other" ? "workspace.approvalClasses.loadFailed" : undefined;
        const selected = tenant === "other" ? "workspace.approvalClasses.loadFailed" : undefined;
        const bareSelect = (): "workspace.approvalClasses.loadFailed" | undefined => {
          if (tenant !== "other") return;
          return "workspace.approvalClasses.loadFailed";
        };
        const implicitSelect = (): "workspace.approvalClasses.loadFailed" | undefined => {
          if (tenant === "other") return "workspace.approvalClasses.loadFailed";
        };
        const nullish = tenant === "other" ? "workspace.approvalClasses.loadFailed" as const : null;
        const alternateFinally = () => {
          try { if (tenant !== "other") return; }
          finally { return "workspace.approvalClasses.loadFailed" as const; }
        };
        const field = "value";
        const selectedSpread = { value: undefined, ...(tenant === "other" ? { [field]: "workspace.approvalClasses.loadFailed" as const } : {}) };
        const alternateComputed = { value: selected, ...{ [field]: "workspace.approvalClasses.loadFailed" as const } };
        const alternateSpread = { value: selected, ...{ value: "workspace.approvalClasses.loadFailed" as const } };
        const selectedAlias = selected;
        const selectedObject = { value: selected } as const;
        const alternateObject = { value: "workspace.approvalClasses.loadFailed" } as const;
        const unknownObject = { value: tenant as string };
        const mixed = (): readonly ["workspace.approvalClasses.loadFailed" | undefined] =>
          [tenant === "other" ? "workspace.approvalClasses.loadFailed" : undefined];
        const empty = (): readonly [] => [];
        const returnedUndefined = (): readonly [undefined] => [undefined];
        const alternate = (): readonly ["workspace.approvalClasses.loadFailed"] => ["workspace.approvalClasses.loadFailed"];
        type MessageKey = "workspace.approvals.httpTargetInvalid" | "workspace.approvalClasses.loadFailed";
        const message = (${
          scalar
            ? 'key: MessageKey = "workspace.approvals.httpTargetInvalid"'
            : '{ key = "workspace.approvals.httpTargetInvalid" }: {key?: MessageKey} = {}'
        }) =>
          t(key${supplied ? ', { origin: "https://fixture.invalid" }' : ""});`,
          )
          .replace('t("workspace.approvalClasses.loadFailed")', `message(${argument})`);
        const uses = substitutionUses(source, caller);
        const executed = settingsRuntimeUses(
          source,
          argument.includes("unknown") ? ["workspace.approvalClasses.loadFailed"] : undefined,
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
          expect(uses.get("workspace.approvalClasses.loadFailed")).toEqual([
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
