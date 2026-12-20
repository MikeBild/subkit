import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");
const modulePath = (path: string) => JSON.stringify(join(root, "qa/runner", path));

async function runCli(report: unknown, retest: boolean) {
  const dir = await mkdtemp(join(tmpdir(), "qa-retest-exit-"));
  try {
    await writeFile(
      join(dir, "subject-meta.json"),
      JSON.stringify({
        kind: "release",
        tag: "v14.18.1",
        version: "14.18.1",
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
mock.module(${modulePath("app/run.ts")}, () => ({ readReports: async () => [], runSuites: async () => [${JSON.stringify(report)}] }));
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
        "connector-oauth",
        ...(retest ? ["--retest", "1469:allow-case"] : []),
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
    const [code, stderr, stdout] = await Promise.all([
      child.exited,
      new Response(child.stderr).text(),
      new Response(child.stdout).text(),
    ]);
    return { code, stderr, stdout, comments: JSON.parse(await readFile(comments, "utf8")) };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const blocked = {
  suite: "connector-oauth",
  outcome: "blocked",
  reason: "The suite exited 1 without a receipt",
  cases: [
    { id: "allow-case", status: "inconclusive" },
    { id: "deny-case", status: "inconclusive" },
  ],
};

test("bug #1601: a retest whose journey ended blocked fails the run and posts no verified comment", async () => {
  const result = await runCli(blocked, true);
  expect(result.code).toBe(1);
  expect(result.stderr).toContain("::error title=journeys-retest-not-passed::");
  expect(result.stdout).toContain("The suite exited 1 without a receipt");
  expect(result.comments).toHaveLength(0);
});

test("bug #1601: a passing retest still exits 0 and posts the verified comment", async () => {
  const result = await runCli(
    {
      ...blocked,
      outcome: "passed",
      reason: "ok",
      cases: [{ id: "allow-case", status: "passed" }],
    },
    true,
  );
  expect({ code: result.code, stderr: result.code ? result.stderr : "" }).toEqual({
    code: 0,
    stderr: "",
  });
  expect(result.comments).toHaveLength(1);
  expect(result.comments[0].number).toBe(1469);
});

test("a run without --retest keeps exit 0 for a blocked suite", async () => {
  const result = await runCli(blocked, false);
  expect(result.code).toBe(0);
  expect(result.stderr).not.toContain("journeys-retest-not-passed");
});
