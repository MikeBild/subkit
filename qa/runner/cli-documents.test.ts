import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import catalog from "../journeys/catalog.json";
import type { Catalog } from "./core/catalog.ts";
import { selectedCases } from "./core/plan.ts";
import type { Subject } from "./core/subject.ts";

const suite = "cli-workflow-documents";
const ids = [
  "cli-deliver-two-distinct-named-documents-in-one-run",
  "cli-download-binary-to-slow-pipeline-without-corruption",
  "cli-download-invalid-destination-reports-recoverable-error",
];

test("AC-1/AC-2/AC-3: the catalog registers all three journeys as automated in one suite", () => {
  const typed = catalog as Catalog;
  expect(typed.suites[suite]?.cases).toEqual(ids);
  for (const id of ids) {
    const journey = typed.journeys.find((row) => row.id === id);
    expect(journey?.status).toBe("automated");
    expect(journey?.suite).toBe(suite);
  }
});

test("AC-4: nightly and targeted plans reach every document case", () => {
  expect(selectedCases(catalog as Catalog, suite, { kind: "main" } as Subject)).toEqual(ids);
  for (const id of ids)
    expect(selectedCases(catalog as Catalog, suite, { kind: "main" } as Subject, [id])).toEqual([
      id,
    ]);
});

async function withoutDocker(script: string) {
  const dir = await mkdtemp(join(tmpdir(), "documents-prerequisite-"));
  try {
    await writeFile(join(dir, "docker"), "#!/bin/sh\nexit 1\n", { mode: 0o700 });
    const output = join(dir, "evidence");
    const child = Bun.spawn(["bash", script, output], {
      env: { ...process.env, PATH: `${dir}:${process.env.PATH}` },
      stdout: "pipe",
      stderr: "pipe",
    });
    const exit = await child.exited;
    const receipt = JSON.parse(await readFile(join(output, "spec-results.json"), "utf8"));
    const teardown = JSON.parse(await readFile(join(output, "teardown.json"), "utf8"));
    return {
      exit,
      cases: receipt.cases.map((row: { id: string; status: string }) => [row.id, row.status]),
      teardown,
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("edge case: unavailable Docker writes three blocked verdicts and exits 77", async () => {
  const script = "qa/cli/workflow-operations/documents.sh";
  expect(catalog.suites[suite].command).toEqual(["bash", script]);
  expect(await withoutDocker(script)).toEqual({
    exit: 77,
    cases: ids.map((id) => [id, "blocked"]),
    teardown: { database_started: false },
  });
});

test("the abort suite keeps its own cases through the shared receipt wrapper", async () => {
  const abort = catalog.suites["cli-workflow-abort"];
  const script = "qa/cli/workflow-operations/abort.sh";
  expect(abort.command).toEqual(["bash", script]);
  expect(await withoutDocker(script)).toEqual({
    exit: 77,
    cases: abort.cases.map((id: string) => [id, "blocked"]),
    teardown: { database_started: false },
  });
});
