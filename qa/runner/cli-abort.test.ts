import { expect, test } from "bun:test";
import catalog from "../journeys/catalog.json";
import type { Catalog } from "./core/catalog.ts";
import { selectedCases } from "./core/plan.ts";
import type { Subject } from "./core/subject.ts";

const ids = [
  "cli-abort-running-workflow-retains-completed-checkpoint",
  "cli-abort-terminal-run-preserves-final-output",
];
test("AC-1/AC-2/AC-3: nightly and targeted plans reach both abort cases", () => {
  expect(
    selectedCases(catalog as Catalog, "cli-workflow-abort", { kind: "main" } as Subject),
  ).toEqual(ids);
  for (const id of ids)
    expect(
      selectedCases(catalog as Catalog, "cli-workflow-abort", { kind: "main" } as Subject, [id]),
    ).toEqual([id]);
});

test("AC-3: unavailable Docker writes both blocked verdicts and exits 77", async () => {
  const { mkdtemp, writeFile, readFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "abort-prerequisite-"));
  try {
    await writeFile(join(dir, "docker"), "#!/bin/sh\nexit 1\n", { mode: 0o700 });
    const output = join(dir, "evidence");
    const child = Bun.spawn(["bash", "qa/cli/workflow-operations/abort.sh", output], {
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

test("concurrent suite invocations isolate Compose projects", async () => {
  const { executeSuite } = await import("./adapters/suite.ts");
  const { mkdtemp, readFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "compose-isolation-"));
  const suite = catalog.suites["cli-workflow-abort"];
  try {
    const results = await Promise.all(
      [0, 1].map((index) =>
        executeSuite(
          "cli-workflow-abort",
          {
            ...suite,
            kind: "receipt",
            platform: "linux-x64",
            subjects: ["main"],
            command: ["bash", "-c", 'printf "%s" "$QA_PROJECT" > "$QA_EVIDENCE/project"'],
          },
          {
            journeys: [],
            root: process.cwd(),
            workDir: join(dir, String(index)),
            subject: { kind: "main" } as Subject,
            subjectEnv: {},
            ports: [18000, 18001, 18002],
          },
        ),
      ),
    );
    const projects = await Promise.all(
      results.map((result) => readFile(join(result.evidenceDir, "project"), "utf8")),
    );
    expect(projects[0]).not.toBe(projects[1]);
    for (const project of projects) expect(project).toMatch(/^[a-z0-9][a-z0-9-]{0,62}$/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
