import { expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const journeys = [
  [
    "workspace-admin-sees-retirement-boundaries-in-cockpit",
    ["cases.soon", "cases.past", "cases.undated"],
  ],
  ["workspace-admin-sees-retiring-endpoint-then-gone-in-cockpit", ["retiring", "gone", "missing"]],
] as const;

for (const [journey, cases] of journeys) {
  const sources = cases.flatMap((name) => [
    ...(name === "missing" ? [] : [`${name}.attention`]),
    `${name}.readback.status`,
    ...(name === "retiring" || name.startsWith("cases.") ? [`${name}.log`] : []),
  ]);
  const views = journey.includes("boundaries")
    ? cases.flatMap((name) => ["en", "de"].map((lang) => `${name}.cockpit.${lang}.text`))
    : ["retiring", "gone"].flatMap((name) =>
        ["en", "de"].map((lang) => `cockpit.${name}.${lang}.text`),
      );

  for (const field of [null, ...sources, ...views]) {
    test(`bug #1189: ${journey} historical replay ${field ? `rejects corrupt ${field}` : "accepts unchanged evidence"}`, () => {
      const root = mkdtempSync(join(process.env.SOFAKIT_WORK ?? tmpdir(), "retirement-history-"));
      try {
        const folder = join(root, "exploratory", journey);
        cpSync(resolve("qa/exploratory", journey), folder, { recursive: true });
        mkdirSync(join(root, "lib"));
        cpSync(resolve("qa/lib/retiring-vendor.mjs"), join(root, "lib/retiring-vendor.mjs"));
        if (field) {
          const fixture = join(folder, "fixtures/observed-v13.4.0.json");
          const recorded = JSON.parse(readFileSync(fixture, "utf8"));
          const parts = field.split(".");
          const key = parts.pop()!;
          const target = parts.reduce((value, part) => value[part], recorded.observed);
          target[key] =
            key === "status"
              ? 500
              : key === "text"
                ? target[key].replace(
                    /Retirement announced|Abschaltung angekündigt|^Endpoint gone$|^Endpunkt gibt es nicht mehr$/gm,
                    "Missing badge",
                  )
                : null;
          writeFileSync(fixture, JSON.stringify(recorded));
        }
        const result = Bun.spawnSync([process.execPath, "test", join(folder, "decide.test.mjs")], {
          stdout: "pipe",
          stderr: "pipe",
        });
        expect(result.exitCode, result.stderr.toString()).toBe(field ? 1 : 0);
        if (field) expect(result.stderr.toString()).toContain("(fail) historical evidence:");
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });
  }
}
