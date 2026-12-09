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
  test(`R8 scans bare uses in another real component: ${locale}`, () => {
    const entry = copy.find(
      (item) =>
        item.catalog === "cockpit" &&
        item.locale === locale &&
        item.key === "workspace.approvals.httpTargetInvalid",
    )!;
    const uses = productionSubstitutionUses((path) => {
      const source = readFileSync(new URL(path, import.meta.url), "utf8");
      return path.endsWith("/mcp-change-approvals.tsx")
        ? source.replace(
            't("workspace.mcpChanges.loadFailed")',
            't("workspace.approvals.httpTargetInvalid")',
          )
        : source;
    });
    const clean = renderedGlossaryText(entry);
    expect(clean).not.toContain("{origin}");
    const displayed = renderedGlossaryText(entry, uses);
    expect(displayed).toContain("{origin}");
    expect(violations([{ ...entry, key: "visible.fixture", text: displayed }], "R8")).toHaveLength(
      1,
    );
  });
