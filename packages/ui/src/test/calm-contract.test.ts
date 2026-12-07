import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import rules from "../../contract/ui-rules.json";

const root = resolve(import.meta.dir, "../../../..");
const read = (file: string) => readFileSync(resolve(root, file), "utf8");
test("AC-1/3: all nine Calm rules map to existing enforcing tests without planned entries", () => {
  const text = read("packages/ui/contract/CALM-UI.md");
  expect(text).not.toContain("planned");
  expect(text).not.toContain("side-panel-model");
  expect(text).toContain("packages/ui/src/templates/detail-page.tsx");
  for (let n = 1; n <= 9; n++) {
    const row = text.split("\n").find((line) => line.startsWith(`| R${n} |`));
    const paths = [...(row?.split("|")[3] ?? "").matchAll(/`([^`]+\.test\.tsx?)`/g)].map(
      (m) => m[1],
    );
    expect(paths.length).toBeGreaterThan(0);
    expect(paths).toEqual(
      (rules.rules as Record<string, { enforced_by: string[] }>)[`CALM-R${n}`]?.enforced_by ?? [],
    );
    for (const path of paths) expect(existsSync(resolve(root, path ?? ""))).toBe(true);
  }
});
test("AC-2: the rule table and target picture are linked", () => {
  expect(read("packages/ui/contract/CALM-UI.md")).toContain("[TARGET.md](TARGET.md)");
  const principle = read("packages/ui/contract/TARGET.md")
    .split("\n")
    .find((line) => line.includes("Visual over text"));
  expect(principle).toContain("R4");
  expect(principle).toContain("R5");
});
