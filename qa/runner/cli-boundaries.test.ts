import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import catalog from "../journeys/catalog.json";
import type { Catalog } from "./core/catalog.ts";
import { selectedCases } from "./core/plan.ts";
import type { Subject } from "./core/subject.ts";

const suite = "cli-workflow-boundaries";
const script = "qa/cli/workflow-operations/boundaries.sh";
const ids = [
  "cli-file-inventory-recovers-at-maximum-page-size",
  "cli-execution-window-partitions-offset-boundary",
  "cli-expiring-key-recover-scheduled-caller",
  "cli-download-uses-original-unicode-filename-by-default",
];
const knownFailing = "cli-file-inventory-recovers-at-maximum-page-size";

test("AC-1..AC-4: the catalog registers all four journeys in one receipt suite", () => {
  const typed = catalog as Catalog;
  const registered = typed.suites[suite];
  expect(registered?.cases).toEqual(ids);
  expect(registered?.command).toEqual(["bash", script]);
  expect(registered?.subjects).toContain("main");
  for (const id of ids) {
    const journey = typed.journeys.find((row) => row.id === id);
    expect(journey?.status).toBe(id === knownFailing ? "known-failing" : "automated");
    expect(journey?.suite).toBe(suite);
  }
  // The observed product defect stays in the catalog with its reason.
  expect(typed.journeys.find((row) => row.id === knownFailing)?.reason).toMatch(/next_cursor/);
});

test("AC-5: nightly and targeted main plans reach every boundary case", () => {
  expect(selectedCases(catalog as Catalog, suite, { kind: "main" } as Subject)).toEqual(ids);
  for (const id of ids)
    expect(selectedCases(catalog as Catalog, suite, { kind: "main" } as Subject, [id])).toEqual([
      id,
    ]);
});

test("edge case: unavailable Docker writes four blocked verdicts and exits 77", async () => {
  const dir = await mkdtemp(join(tmpdir(), "boundaries-prerequisite-"));
  try {
    await writeFile(join(dir, "docker"), "#!/bin/sh\nexit 1\n", { mode: 0o700 });
    const output = join(dir, "evidence");
    const child = Bun.spawn(["bash", script, output], {
      env: { ...process.env, PATH: `${dir}:${process.env.PATH}` },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(await child.exited).toBe(77);
    const receipt = JSON.parse(await readFile(join(output, "spec-results.json"), "utf8"));
    expect(
      receipt.cases.map((row: { id: string; status: string }) => [row.id, row.status]),
    ).toEqual(ids.map((id) => [id, "blocked"]));
    expect(JSON.parse(await readFile(join(output, "teardown.json"), "utf8"))).toEqual({
      database_started: false,
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
