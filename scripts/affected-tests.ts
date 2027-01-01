#!/usr/bin/env bun

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import {
  type AliasScope,
  buildAffectedGraph,
  diffArgs,
  dockerStatus,
  isTestFile,
  parseAffectedArgs,
  parseTsconfigPaths,
  partitionRunnable,
  type RunOutcome,
  runPool,
  selectRuntimeAffected,
  selectWithinBudget,
  summarize,
} from "../apps/engine/scripts/audit/import-graph.ts";
import { DELIVERY_TESTS, requiredTests } from "./lib/affected-selection.ts";
import { runAffectedTest } from "./lib/affected-test-run.ts";

const REPO = path.resolve(import.meta.dir, "..");
const SOURCE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const ROOTS = /^(?:apps|packages|scripts|tests)\//;
const SKIPPED = /(?:^|\/)(?:node_modules|dist|\.stryker-tmp)\//;
const PR_TEST = /\.test\.tsx?$/;
const MAX_BYTES = 1024 * 1024;
const TSCONFIGS = ["tsconfig.json", "apps/cockpit/tsconfig.json"];

function git(args: readonly string[]): string[] {
  return execFileSync("git", args, { cwd: REPO, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

function exists(rel: string): boolean {
  return existsSync(path.join(REPO, rel));
}

function readText(rel: string): string | null {
  const abs = path.join(REPO, rel);
  try {
    if (statSync(abs).size > MAX_BYTES) return null;
    return readFileSync(abs, "utf8");
  } catch {
    return null;
  }
}

function aliasScopes(): AliasScope[] {
  return TSCONFIGS.filter(exists).map((file) =>
    parseTsconfigPaths(
      path.posix.dirname(file) === "." ? "" : path.posix.dirname(file),
      readFileSync(path.join(REPO, file), "utf8"),
    ),
  );
}

async function runTest(file: string): Promise<RunOutcome> {
  const outcome = await runAffectedTest(REPO, file);
  process.stdout.write(`${outcome.exitCode === 0 ? "PASS" : "FAIL"} ${file}\n`);
  return outcome;
}

if (process.argv.length === 3 && process.argv[2] === "--list-delivery") {
  for (const test of DELIVERY_TESTS) console.log(test);
  process.exit(0);
}

const args = parseAffectedArgs(process.argv.slice(2), process.env);
if ("error" in args) {
  console.error(args.error);
  console.error(
    "usage: bun run scripts/affected-tests.ts [--list] [--depth <n>] [--direct-from <n>] [--workers <n>] [<git-range>] | --list-delivery",
  );
  process.exit(2);
}

const changed = [
  ...new Set([
    ...git(diffArgs(args.range)),
    ...(args.range === null ? git(["ls-files", "--others", "--exclude-standard"]) : []),
  ]),
].sort();
const tracked = git(["ls-files", "--cached", "--others", "--exclude-standard"]).filter(
  (f) => !SKIPPED.test(f) && exists(f),
);
const files = tracked.filter((f) => SOURCE.test(f) && ROOTS.test(f));
const reverse = buildAffectedGraph(files, readText, aliasScopes(), exists);
const { selection, depth, wide } = selectWithinBudget(
  (levels) =>
    selectRuntimeAffected({
      changed,
      testFiles: files.filter(isTestFile),
      reverse,
      depth: levels,
      testText: (test) => readText(test) ?? "",
      exists,
    }),
  args.depth ?? Number.POSITIVE_INFINITY,
  args.directFrom,
);
if (wide !== null)
  console.error(
    `WIDE ${wide} affected test file(s): running the ${selection.tests.length} direct one(s) and the tests every change needs, the nightly full suite covers the rest`,
  );

// Unlike the graph, this read throws: a file that cannot be read must not drop out of the selection.
const readWhole = (rel: string) => readFileSync(path.join(REPO, rel), "utf8");
const required = requiredTests({
  changed,
  testFiles: tracked.filter((f) => PR_TEST.test(f)),
  testText: readWhole,
  manifests: tracked
    .filter((f) => f.endsWith(".json"))
    .map((file) => ({ path: file, text: readWhole(file) })),
  exists,
});
const selected = [...new Set([...selection.tests, ...required])].sort();

function dockerResponds(): boolean {
  try {
    return spawnSync("docker", ["info"], { stdio: "ignore", timeout: 15_000 }).status === 0;
  } catch {
    return false;
  }
}

const { run, skipped } = partitionRunnable(selected, () =>
  dockerStatus(process.env, dockerResponds),
);
for (const skip of skipped) console.error(`SKIP ${skip.file} (${skip.reason})`);

if (args.list) {
  for (const test of run) console.log(test);
  process.exit(0);
}
if (run.length === 0) {
  console.log(
    `no affected tests to run for ${changed.length} changed file(s)${skipped.length > 0 ? `, ${skipped.length} skipped` : ""}`,
  );
  process.exit(0);
}
console.log(
  `${run.length} affected test file(s) for ${changed.length} changed file(s), ${args.workers} worker(s), ${Number.isFinite(depth) ? `depth ${depth}` : "full dependency graph"}`,
);
const outcomes = await runPool(run, args.workers, runTest);
const summary = summarize(outcomes);
for (const outcome of outcomes.filter((o) => o.exitCode !== 0)) {
  console.log(`\n--- ${outcome.file} ---\n${outcome.output.split("\n").slice(-40).join("\n")}`);
}
console.log(`\n${summary.text}${skipped.length > 0 ? `, ${skipped.length} skipped` : ""}`);
process.exit(summary.failed === 0 ? 0 : 1);
