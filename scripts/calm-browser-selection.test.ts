import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { buildReverseGraph, selectAffected } from "../apps/engine/scripts/audit/import-graph";
import {
  aliasScopes,
  loadTestLayers,
  readRepoText,
  repoSourceFiles,
} from "../apps/engine/scripts/audit/test-layer-source";

const repo = resolve(import.meta.dir, "..");
const entries = [
  "tests/e2e/calm-state.e2e.test.tsx",
  "tests/e2e/calm-technical.e2e.test.tsx",
  "tests/e2e/calm-timeline.e2e.test.ts",
];
test("Calm browser entries follow production and fixture changes in the affected graph", () => {
  const reverse = buildReverseGraph(
    repoSourceFiles(repo),
    (p) => readRepoText(repo, p),
    aliasScopes(repo),
    (p) => existsSync(resolve(repo, p)),
  );
  for (const [source, expected] of [
    ["packages/ui/src/organisms/collection.tsx", entries[0]],
    ["packages/ui/src/test/calm-collection.test-support.tsx", entries[0]],
    ["packages/ui/src/templates/detail-page.tsx", entries[1]],
    ["apps/cockpit/src/features/audit/ui/audit-kind-detail.tsx", entries[1]],
    ["apps/cockpit/src/features/audit/model/audit-entries-fixtures.ts", entries[1]],
    ["apps/cockpit/src/features/audit/ui/audit-timeline.tsx", entries[2]],
    ...entries
      .slice(0, 2)
      .map((entry) => ["packages/ui/src/test/cockpit-css.test-support.ts", entry]),
  ] as const) {
    expect(
      selectAffected({ changed: [source!], testFiles: entries, reverse, depth: Infinity }).tests,
    ).toContain(expected!);
  }
}, 30_000);
test("Calm Chromium entries are isolated e2e tests and discovered by shard selection", () => {
  const layers = loadTestLayers(repo);
  for (const entry of entries) {
    expect(layers.e2e).toContain(entry);
    expect(layers.unit).not.toContain(entry);
  }
  const selected = [1, 2].flatMap((shard) => {
    const result = Bun.spawnSync(
      ["bun", "scripts/test-files-isolated.ts", "--list", "--shard", `${shard}/2`, ...entries],
      { cwd: repo },
    );
    expect(result.exitCode).toBe(0);
    return result.stdout.toString().trim().split("\n").filter(Boolean);
  });
  expect(selected.sort()).toEqual([...entries].sort());
});
