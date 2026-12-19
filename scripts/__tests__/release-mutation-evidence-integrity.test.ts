import { afterEach, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync,
  chmodSync,
  cpSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { frozenWaveFixture } from "../../apps/engine/scripts/__tests__/fixtures/frozen-wave.ts";
import { digestCanonical } from "../../apps/engine/scripts/audit/mutation-wave.ts";
import { executeMutationWave } from "../../apps/engine/scripts/run-mutation-shards.ts";
import {
  buildReleaseMutationReceipt,
  checkReleaseMutationEvidence,
  releaseMutationReceiptPath,
} from "../release-mutation-evidence.ts";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const git = (root: string, ...args: string[]) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();

async function sealedReleaseFixture() {
  const f = frozenWaveFixture();
  roots.push(f.root);
  const original = f.wave.shards[0]!;
  f.wave.shards = ["alpha", "beta"].map((id, index) => {
    const targets = f.targets.filter((_, offset) => offset % 2 === index);
    return {
      ...original,
      id,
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
    const config = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
    const files = Object.fromEntries(config.mutate.map((file) => [file, {
      language: 'typescript',
      source: fs.readFileSync(file, 'utf8'),
      mutants: [{ id: file, mutatorName: 'BooleanLiteral', replacement: 'false', status: 'Killed',
        location: { start: { line: 1, column: 24 }, end: { line: 1, column: 28 } } }],
    }]));
    fs.writeFileSync(path.join(path.dirname(process.argv[3]), 'mutation.json'),
      JSON.stringify({ schemaVersion: '1', thresholds: { high: 100, low: 100 }, config, files }));
  `,
  );
  const first = await executeMutationWave({
    repo: f.root,
    manifestPath: f.manifestPath,
    timeoutMs: 20_000,
  });
  const backup = join(tmpdir(), `subkit-release-integrity-${process.pid}-${Date.now()}`);
  roots.push(backup);
  cpSync(dirname(first), backup, { recursive: true });
  const second = await executeMutationWave({
    repo: f.root,
    manifestPath: f.manifestPath,
    timeoutMs: 20_000,
  });
  cpSync(backup, dirname(first), { recursive: true });
  writeFileSync(
    join(f.root, ".gitignore"),
    ".reports/\n.stryker-tmp/\n.artifacts/goal-verification/\n",
  );
  git(f.root, "init", "-q");
  git(f.root, "add", "-A");
  git(
    f.root,
    "-c",
    "user.name=fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "commit",
    "-qm",
    "fixture",
  );
  const commit = git(f.root, "rev-parse", "HEAD");
  const tree = git(f.root, "rev-parse", "HEAD^{tree}");
  const firstRun = dirname(first);
  const pristine = join(backup, "pristine");
  const seal = () => {
    const unionText = readFileSync(first, "utf8");
    const receipt = buildReleaseMutationReceipt({
      commit,
      tree,
      unionPath: relative(f.root, first),
      unionText,
      recordedAt: "2026-12-19T00:00:00.000Z",
    });
    const path = releaseMutationReceiptPath(f.root, commit);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${JSON.stringify(receipt, null, 2)}\n`);
  };
  seal();
  cpSync(firstRun, pristine, { recursive: true });
  const restore = () => {
    rmSync(firstRun, { recursive: true, force: true });
    cpSync(pristine, firstRun, { recursive: true });
    seal();
  };
  const editUnion = (edit: (union: Record<string, unknown>) => void) => {
    const union = JSON.parse(readFileSync(first, "utf8")) as Record<string, unknown>;
    edit(union);
    writeFileSync(first, `${JSON.stringify(union, null, 2)}\n`);
    seal();
  };
  const refreshShardHash = (id: string) =>
    editUnion((union) => {
      for (const shard of union.shards as { id: string; receipt_sha256: string }[])
        if (shard.id === id)
          shard.receipt_sha256 = hash(readFileSync(join(firstRun, id, "receipt.json"), "utf8"));
    });
  const editReceipt = (id: string, edit: (receipt: Record<string, unknown>) => void) => {
    const path = join(firstRun, id, "receipt.json");
    const receipt = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
    edit(receipt);
    writeFileSync(path, `${JSON.stringify(receipt, null, 2)}\n`);
    refreshShardHash(id);
  };
  return {
    root: f.root,
    firstRun,
    secondRun: dirname(second),
    restore,
    editUnion,
    refreshShardHash,
    editReceipt,
  };
}

test("bug #1352: the release check validates every shard the union references", async () => {
  const f = await sealedReleaseFixture();
  expect(readdirSync(dirname(f.firstRun)).sort()).toHaveLength(2);
  expect(checkReleaseMutationEvidence(f.root).detected).toBeGreaterThan(0);

  rmSync(join(f.firstRun, "alpha"), { recursive: true });
  expect(() => checkReleaseMutationEvidence(f.root)).toThrow("alpha");
  f.restore();

  f.editUnion((union) => {
    union.shards = (union.shards as { id: string }[]).filter((shard) => shard.id !== "alpha");
  });
  expect(() => checkReleaseMutationEvidence(f.root)).toThrow("alpha");
  f.restore();

  rmSync(join(f.firstRun, "alpha"), { recursive: true });
  cpSync(join(f.secondRun, "alpha"), join(f.firstRun, "alpha"), { recursive: true });
  f.refreshShardHash("alpha");
  expect(() => checkReleaseMutationEvidence(f.root)).toThrow("run_id");
  f.restore();

  for (const field of ["runtime_artifact_digest_sha256", "test_sha256"]) {
    const path = join(f.firstRun, "alpha/receipt.json");
    const receipt = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
    receipt[field] = "0".repeat(64);
    writeFileSync(path, `${JSON.stringify(receipt, null, 2)}\n`);
    f.refreshShardHash("alpha");
    expect(() => checkReleaseMutationEvidence(f.root)).toThrow(field);
    f.restore();
  }

  f.editUnion((union) => {
    const summary = union.score_summary as Record<string, number>;
    summary.detected += 1;
  });
  expect(() => checkReleaseMutationEvidence(f.root)).toThrow("score");
  f.restore();

  expect(checkReleaseMutationEvidence(f.root).detected).toBeGreaterThan(0);
}, 60_000);

test("bug #1352: the release check binds receipts to their run's ticket and runtime snapshot", async () => {
  const f = await sealedReleaseFixture();
  const ticketPath = (run: string) => join(run, "mutation-validation-ticket.json");
  const ticketOf = (run: string) =>
    JSON.parse(readFileSync(ticketPath(run), "utf8")) as {
      run_id: string;
      runtime_snapshot_path: string;
      runtime_snapshot_sha256: string;
    };
  const second = ticketOf(f.secondRun);
  expect(ticketOf(f.firstRun).runtime_snapshot_sha256).not.toBe(second.runtime_snapshot_sha256);
  expect(checkReleaseMutationEvidence(f.root).detected).toBeGreaterThan(0);

  f.editReceipt("alpha", (receipt) => {
    receipt.runtime_snapshot_sha256 = second.runtime_snapshot_sha256;
  });
  expect(() => checkReleaseMutationEvidence(f.root)).toThrow("runtime_snapshot_sha256");
  f.restore();

  cpSync(ticketPath(f.secondRun), ticketPath(f.firstRun));
  const swappedTicketSha256 = hash(readFileSync(ticketPath(f.firstRun), "utf8"));
  for (const id of ["alpha", "beta"])
    f.editReceipt(id, (receipt) => {
      receipt.parent_validation_ticket_sha256 = swappedTicketSha256;
    });
  expect(() => checkReleaseMutationEvidence(f.root)).toThrow("validation ticket run_id");
  f.restore();

  rmSync(join(f.root, ticketOf(f.firstRun).runtime_snapshot_path), { recursive: true });
  expect(() => checkReleaseMutationEvidence(f.root)).toThrow("runtime snapshot");
  f.restore();

  const executable = join(f.root, ticketOf(f.firstRun).runtime_snapshot_path, "dist/subkit");
  chmodSync(executable, 0o755);
  appendFileSync(executable, "echo altered\n");
  expect(() => checkReleaseMutationEvidence(f.root)).toThrow("runtime snapshot");
  f.restore();

  const seal = join(
    f.root,
    ticketOf(f.firstRun).runtime_snapshot_path,
    "runtime-snapshot.seal.json",
  );
  rmSync(seal);
  expect(() => checkReleaseMutationEvidence(f.root)).toThrow("runtime snapshot seal");
  f.restore();

  expect(checkReleaseMutationEvidence(f.root).detected).toBeGreaterThan(0);
}, 60_000);

test("bug #1352: the release check rejects a retained ticket with foreign or incomplete inputs", async () => {
  const f = await sealedReleaseFixture();
  const ticketPath = join(f.firstRun, "mutation-validation-ticket.json");
  const foreign = "7df9b62f".padEnd(64, "0");
  const editTicket = (edit: (ticket: Record<string, unknown>) => void) => {
    const ticket = JSON.parse(readFileSync(ticketPath, "utf8")) as Record<string, unknown>;
    edit(ticket);
    writeFileSync(ticketPath, `${JSON.stringify(ticket, null, 2)}\n`);
    const ticketSha256 = hash(readFileSync(ticketPath, "utf8"));
    for (const id of ["alpha", "beta"])
      f.editReceipt(id, (receipt) => {
        receipt.parent_validation_ticket_sha256 = ticketSha256;
      });
  };
  expect(checkReleaseMutationEvidence(f.root).detected).toBeGreaterThan(0);

  const variations: [string, (ticket: Record<string, unknown>) => void][] = [
    ["runtime_input_source_sha256", (t) => (t.runtime_input_source_sha256 = foreign)],
    ["closure_source_sha256", (t) => (t.closure_source_sha256 = foreign)],
    ["runtime_input_paths_sha256", (t) => (t.runtime_input_paths_sha256 = foreign)],
    ["closure_paths_sha256", (t) => (t.closure_paths_sha256 = foreign)],
    ["shards", (t) => (t.shards = (t.shards as unknown[]).slice(1))],
    ["test_paths", (t) => (t.test_paths = [])],
    ["test_paths_sha256", (t) => (t.test_paths_sha256 = "0".repeat(64))],
    ["target_inventory_sha256", (t) => (t.target_inventory_sha256 = "0".repeat(64))],
    [
      "target_inventory",
      (t) => {
        const inventory = (t.target_inventory as unknown[]).slice(1);
        t.target_inventory = inventory;
        t.target_inventory_sha256 = digestCanonical(inventory);
      },
    ],
    ["runtime_inputs", (t) => (t.runtime_inputs = (t.runtime_inputs as unknown[]).slice(1))],
    ["closure_files", (t) => (t.closure_files = (t.closure_files as unknown[]).slice(1))],
    ["ownership_sha256", (t) => (t.ownership_sha256 = "0".repeat(64))],
    ["patch_provenance_sha256", (t) => (t.patch_provenance_sha256 = "0".repeat(64))],
    ["patch_inputs", (t) => (t.patch_inputs = [])],
  ];
  for (const [field, edit] of variations) {
    editTicket(edit);
    expect(() => checkReleaseMutationEvidence(f.root), field).toThrow(field);
    f.restore();
    expect(checkReleaseMutationEvidence(f.root).detected, field).toBeGreaterThan(0);
  }
}, 120_000);
