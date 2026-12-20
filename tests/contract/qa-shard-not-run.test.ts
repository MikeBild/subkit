import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { suitesNotRun } from "../../qa/runner/core/retest.ts";

const root = resolve(import.meta.dir, "../..");
const modulePath = (path: string) => JSON.stringify(join(root, "qa/runner", path));
const refused = '/verification/trigger answered 404: {"error":"task_not_found"}';

/** Runs `cli.ts run` with the runner replaced by one that returns the given reports. */
async function runCli(reports: unknown[], retest: boolean) {
  const dir = await mkdtemp(join(tmpdir(), "qa-shard-not-run-"));
  try {
    await writeFile(
      join(dir, "subject-meta.json"),
      JSON.stringify({
        kind: "release",
        tag: "v14.18.2",
        version: "14.18.2",
        commit: "c".repeat(40),
        engineImage: "fixture",
        artifactSha256: "d".repeat(64),
        assetDigests: {},
      }),
    );
    const comments = join(dir, "comments.json");
    await writeFile(comments, "[]");
    const preload = join(dir, "preload.ts");
    await writeFile(
      preload,
      `import { mock } from "bun:test";
mock.module(${modulePath("adapters/subject.ts")}, () => ({ installSubject: async () => ({}), buildMainSubject: async () => {}, resolveReleaseSubject: async () => {} }));
mock.module(${modulePath("adapters/environment.ts")}, () => ({ withoutDockerEnv: async () => ({}) }));
mock.module(${modulePath("adapters/github.ts")}, () => ({ githubClient: () => ({ comment: async (number, body) => Bun.write(${JSON.stringify(comments)}, JSON.stringify([{number, body}])) }) }));
mock.module(${modulePath("app/run.ts")}, () => ({ readReports: async () => [], runSuites: async () => ${JSON.stringify(reports)} }));
`,
    );
    const child = Bun.spawn(
      [
        process.execPath,
        "--preload",
        preload,
        "qa/runner/cli.ts",
        "run",
        "--subject",
        dir,
        "--suites",
        "cli-workflow",
        ...(retest ? ["--retest", "1570:cli-workflow-documents"] : []),
        "--out",
        dir,
      ],
      {
        cwd: root,
        env: { ...process.env, QA_PUBLISH: "1", SOFAKIT_URL: "", SOFAKIT_TOKEN: "" },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const [code, stderr] = await Promise.all([
      child.exited,
      new Response(child.stderr).text(),
      new Response(child.stdout).text(),
    ]);
    return { code, stderr, comments: JSON.parse(await readFile(comments, "utf8")) };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const notStarted = {
  suite: "cli-workflow",
  outcome: "blocked",
  reason: "The runner could not complete the suite",
  cases: [],
  error: refused,
};

test("bug #1602: a suite that could not start is listed as not run", () => {
  expect(
    suitesNotRun([notStarted, { suite: "cli", cases: [{ id: "a", status: "passed" }] }]),
  ).toEqual([`cli-workflow: ${refused}`]);
  expect(suitesNotRun([{ suite: "api", cases: [] }])).toEqual([]);
});

test("bug #1602: a suite that ran but lost its receipt is not listed as not run", () => {
  expect(
    suitesNotRun([
      {
        suite: "api",
        cases: [{ id: "create-key", status: "passed" }],
        error: "synthetic ECONNRESET",
      },
    ]),
  ).toEqual([]);
});

test("bug #1602: a retest shard whose journey could not start fails", async () => {
  const result = await runCli([notStarted], true);
  expect(result.code).toBe(1);
  expect(result.stderr).toContain(`::error title=journeys-suite-not-run::cli-workflow: ${refused}`);
  expect(result.comments).toHaveLength(0);
});

test("bug #1602: a scheduled shard whose suite could not start fails", async () => {
  const result = await runCli([notStarted], false);
  expect(result.code).toBe(1);
  expect(result.stderr).toContain("::error title=journeys-suite-not-run::");
});

test("bug #1602: a passing retest shard stays green", async () => {
  const result = await runCli(
    [
      {
        suite: "cli-workflow",
        outcome: "passed",
        reason: "ok",
        cases: [{ id: "cli-workflow-documents", status: "passed" }],
      },
    ],
    true,
  );
  expect({ code: result.code, stderr: result.code ? result.stderr : "" }).toEqual({
    code: 0,
    stderr: "",
  });
  expect(result.comments).toHaveLength(1);
});
