import { afterEach, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { executeMutationWave } from "../run-mutation-shards.ts";
import { frozenWaveFixture } from "./fixtures/frozen-wave.ts";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function campaignFixture(
  mode: "timeout" | "infrastructure" | "interrupt" | "multiple" | "partial-timeout",
) {
  const f = frozenWaveFixture();
  roots.push(f.root);
  const original = f.wave.shards[0]!;
  f.wave.worker_budget = 1;
  f.wave.shards = Array.from({ length: 25 }, (_, index) => {
    const targets = f.targets.filter((_, offset) => offset % 25 === index);
    return {
      ...original,
      id: `group-${String(index).padStart(2, "0")}`,
      targets,
      tests: original.tests.filter((entry) => targets.includes(entry.covers_targets[0]!)),
    };
  });
  writeFileSync(f.manifestPath, JSON.stringify(f.wave));
  f.put(
    "node_modules/@stryker-mutator/core/bin/stryker.js",
    `
    const fs = require('node:fs');
    const path = require('node:path');
    const directory = path.dirname(process.argv[3]);
    fs.appendFileSync('executed.jsonl', JSON.stringify(path.basename(directory)) + '\\n');
    if (path.basename(directory) === 'group-07' && ['multiple', 'partial-timeout'].includes(${JSON.stringify(mode)})) process.exit(1);
    if (path.basename(directory) === 'group-05' && ${JSON.stringify(mode)} === 'partial-timeout') {
      fs.writeFileSync(path.join(directory, 'mutation.json'), '{"files":');
      process.exit(0);
    }
    if (path.basename(directory) === 'group-03' && ${JSON.stringify(mode)} === 'partial-timeout')
      fs.writeFileSync(path.join(directory, 'mutation.json'), '{"files":');
    if (path.basename(directory) === 'group-03' && ${JSON.stringify(mode)} === 'infrastructure') {
      fs.writeFileSync(path.join(path.dirname(process.env.SUBKIT_MUTATION_PARENT_TICKET_PATH),
        'core-test-runner-infrastructure-failure.json'), JSON.stringify({status:'failed', reason:'fixture shared infrastructure failure'}));
      process.exit(1);
    }
    if (path.basename(directory) === 'group-03' && ${JSON.stringify(mode)} === 'interrupt') process.kill(process.ppid, 'SIGTERM');
    if (path.basename(directory) === 'group-03') setInterval(() => {}, 1000);
    else fs.writeFileSync(path.join(directory, 'mutation.json'), JSON.stringify({ files: {} }));
  `,
  );
  return f;
}

test("bug #1352: a watchdog timeout retains earlier receipts and collects all later groups", async () => {
  const f = campaignFixture("timeout");
  await expect(
    executeMutationWave({
      repo: f.root,
      manifestPath: f.manifestPath,
      timeoutMs: 500,
    }),
  ).rejects.toThrow();
  const waveRoot = join(f.root, ".reports/mutation/runs", f.wave.wave_id);
  const runRoot = join(waveRoot, readdirSync(waveRoot)[0]!);
  expect(existsSync(join(runRoot, "group-00/receipt.json"))).toBe(true);
  expect(existsSync(join(runRoot, "group-03/failure.json"))).toBe(true);
  const executed = readFileSync(join(f.root, "executed.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  expect(executed).toHaveLength(25);
  expect(executed.at(-1)).toBe("group-24");
  expect(existsSync(join(runRoot, "group-24/receipt.json"))).toBe(true);
  expect(existsSync(join(runRoot, "union.json"))).toBe(false);
  expect(JSON.parse(readFileSync(join(runRoot, "failed.json"), "utf8")).failures).toHaveLength(1);
  const verificationRoot = join(f.root, ".artifacts/goal-verification/runs");
  const outcomes = readdirSync(verificationRoot).map((id) =>
    JSON.parse(readFileSync(join(verificationRoot, id, "result.json"), "utf8")),
  );
  expect(outcomes.filter((result) => result.timedOut)).toEqual([
    expect.objectContaining({ status: "failed", timedOut: true, parentInterrupted: false }),
  ]);
}, 30_000);

test("bug #1352: separate failed batches retain every failure and never publish a union", async () => {
  const f = campaignFixture("multiple");
  await expect(
    executeMutationWave({ repo: f.root, manifestPath: f.manifestPath, timeoutMs: 500 }),
  ).rejects.toThrow("Mutation wave failed");
  const waveRoot = join(f.root, ".reports/mutation/runs", f.wave.wave_id);
  const runRoot = join(waveRoot, readdirSync(waveRoot)[0]!);
  const failures = JSON.parse(readFileSync(join(runRoot, "failed.json"), "utf8")).failures;
  expect(failures).toHaveLength(2);
  expect(failures[0]).toStartWith("group-03:");
  expect(failures[1]).toStartWith("group-07:");
  for (let index = 0; index < 25; index++) {
    const group = `group-${String(index).padStart(2, "0")}`;
    const artifact = index === 3 || index === 7 ? "failure.json" : "receipt.json";
    expect(existsSync(join(runRoot, group, artifact))).toBe(true);
  }
  expect(readFileSync(join(f.root, "executed.jsonl"), "utf8").trim().split("\n")).toHaveLength(25);
  expect(existsSync(join(runRoot, "union.json"))).toBe(false);
}, 30_000);

test("bug #1352: a timed-out group with a partial report stays in failed.json beside another failure", async () => {
  const f = campaignFixture("partial-timeout");
  await expect(
    executeMutationWave({ repo: f.root, manifestPath: f.manifestPath, timeoutMs: 500 }),
  ).rejects.toThrow("Mutation wave failed");
  const waveRoot = join(f.root, ".reports/mutation/runs", f.wave.wave_id);
  const runRoot = join(waveRoot, readdirSync(waveRoot)[0]!);
  const failures = JSON.parse(readFileSync(join(runRoot, "failed.json"), "utf8")).failures;
  expect(failures).toHaveLength(2);
  expect(failures[0]).toStartWith("group-03:");
  expect(failures[0]).toContain("timed out");
  expect(failures[1]).toStartWith("group-07:");
  expect(existsSync(join(runRoot, "group-03/receipt.json"))).toBe(false);
  const unionErrors = JSON.parse(readFileSync(join(runRoot, "failed.json"), "utf8")).union_errors;
  expect(unionErrors).toContain("shard group-05 report is invalid JSON");
  expect(unionErrors).not.toContain("missing shard result: group-03");
  expect(JSON.parse(readFileSync(join(runRoot, "group-03/failure.json"), "utf8"))).toMatchObject({
    timed_out: true,
    parent_interrupted: false,
  });
  expect(readFileSync(join(f.root, "executed.jsonl"), "utf8").trim().split("\n")).toHaveLength(25);
  expect(existsSync(join(runRoot, "union.json"))).toBe(false);
}, 30_000);

test("shared infrastructure failure still stops subsequent mutation batches", async () => {
  const f = campaignFixture("infrastructure");
  await expect(
    executeMutationWave({ repo: f.root, manifestPath: f.manifestPath, timeoutMs: 2000 }),
  ).rejects.toThrow("mutation runner infrastructure failed");
  expect(readFileSync(join(f.root, "executed.jsonl"), "utf8").trim().split("\n")).toHaveLength(4);
  const waveRoot = join(f.root, ".reports/mutation/runs", f.wave.wave_id);
  const runRoot = join(waveRoot, readdirSync(waveRoot)[0]!);
  expect(existsSync(join(runRoot, "union.json"))).toBe(false);
  expect(existsSync(join(runRoot, "failed.json"))).toBe(true);
}, 30_000);

test("parent interruption stops subsequent mutation batches", async () => {
  const f = campaignFixture("interrupt");
  await expect(
    executeMutationWave({ repo: f.root, manifestPath: f.manifestPath, timeoutMs: 2000 }),
  ).rejects.toThrow("Mutation wave interrupted");
  expect(readFileSync(join(f.root, "executed.jsonl"), "utf8").trim().split("\n")).toHaveLength(4);
}, 30_000);
