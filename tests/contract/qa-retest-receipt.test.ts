import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

for (const outcome of ["blocked", "regression"]) {
  test(`bug #1423: CLI ${outcome} report gates the passing retest comment`, async () => {
    const dir = await mkdtemp(join(tmpdir(), "qa-retest-receipt-"));
    const root = resolve(import.meta.dir, "../..");
    const modulePath = (path: string) => JSON.stringify(join(root, "qa/runner", path));
    try {
      await writeFile(
        join(dir, "subject-meta.json"),
        JSON.stringify({
          kind: "release",
          tag: "v14.11.4",
          version: "14.11.4",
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
mock.module(${modulePath("app/run.ts")}, () => ({ readReports: async () => [], runSuites: async () => [{ suite: "synthetic", outcome: ${JSON.stringify(outcome)}, reason: "synthetic receipt result", cases: [{ id: "create-key", status: "failed" }, { id: "rename-key", status: "passed" }] }] }));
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
          "synthetic",
          "--retest",
          "100:rename-key",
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
      expect({ code, stderr: code ? stderr : "" }).toEqual({ code: 0, stderr: "" });
      const posted = JSON.parse(await readFile(comments, "utf8"));
      expect(posted).toHaveLength(outcome === "blocked" ? 0 : 1);
      if (outcome !== "blocked") expect(posted[0].number).toBe(100);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
}
