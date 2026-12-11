import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");
const suite = "launcher-cockpit-skills-inventory-b";
const ids = ["cockpit-skills-inventory-column-toggle-b", "cockpit-skills-inventory-name-sort-b"];
const release = {
  kind: "release",
  tag: "v14.9.2",
  version: "14.9.2",
  commit: "8f1eaa8d8caf7671ab16fe754e8074979c65807a",
  engineImage: "fixture",
  artifactSha256: "a".repeat(64),
  assetDigests: {},
};

async function fixture(run: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "historical-cli-"));
  try {
    await writeFile(join(dir, "subject-meta.json"), JSON.stringify(release));
    await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
async function cli(args: string[], preload?: string) {
  const proc = Bun.spawn(
    [process.execPath, ...(preload ? ["--preload", preload] : []), "qa/runner/cli.ts", ...args],
    {
      cwd: root,
      env: { ...process.env, QA_PUBLISH: "0", SOFAKIT_URL: "", SOFAKIT_TOKEN: "" },
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  expect({ code, err: code ? err : "" }).toEqual({ code: 0, err: "" });
  return out;
}

test("bug #1355: CLI plans both historical IDs from prepared subject identity", () =>
  fixture(async (dir) => {
    const out = await cli(["plan", "--subject", dir, "--only", ids.join(",")]);
    expect(JSON.parse(out).include).toEqual([{ shard: 1, suites: suite }]);
  }));

for (const [label, subject] of [
  ["main", { ...release, kind: "main", assetsDir: "/fixture" }],
  ["other release", { ...release, tag: "v14.9.3" }],
  ["wrong commit", { ...release, commit: "b".repeat(40) }],
] as const)
  test(`CLI excludes historical IDs on ${label}`, () =>
    fixture(async (dir) => {
      await writeFile(join(dir, "subject-meta.json"), JSON.stringify(subject));
      expect(
        JSON.parse(await cli(["plan", "--subject", dir, "--only", ids.join(",")])).include,
      ).toEqual([]);
    }));

for (const [label, only, subject, count] of [
  ["two explicit IDs", ids.join(","), release, 2],
  ["whole suite", undefined, release, 6],
  ["current siblings", undefined, { ...release, kind: "main", assetsDir: "/fixture" }, 4],
] as const)
  test(`bug #1355: CLI suite assignment preserves ${label}`, () =>
    fixture(async (dir) => {
      await writeFile(join(dir, "subject-meta.json"), JSON.stringify(subject));
      const preload = join(dir, "preload.ts");
      // Replace only installation and browser execution; keep CLI, catalog, planner and run orchestration real.
      await writeFile(
        preload,
        `import { mock } from "bun:test";
mock.module(${JSON.stringify(join(root, "qa/runner/adapters/subject.ts"))}, () => ({ installSubject: async () => ({}), buildMainSubject: async () => { throw new Error("unexpected build"); }, resolveReleaseSubject: async () => { throw new Error("unexpected resolve"); } }));
mock.module(${JSON.stringify(join(root, "qa/runner/adapters/environment.ts"))}, () => ({ withoutDockerEnv: async () => ({}) }));
mock.module(${JSON.stringify(join(root, "qa/runner/adapters/suite.ts"))}, () => ({ executeSuite: async (name, suite, context) => ({
 evidenceDir: "/unused", logPath: "/unused", run: { exitCode: 0, timedOut: false, cleanupVerified: true,
 receipt: { status: "passed", engine_log_missing: [], attempts: context.only.map(id => ({ id, status: "passed" })) } }
}) }));`,
      );
      await cli(
        [
          "run",
          "--subject",
          dir,
          "--suites",
          suite,
          ...(only ? ["--only", only] : []),
          "--out",
          join(dir, "run"),
        ],
        preload,
      );
      const reports = JSON.parse(await readFile(join(dir, "run/reports.json"), "utf8"));
      const cases = reports.flatMap((r: { cases: { id: string }[] }) => r.cases.map((c) => c.id));
      expect(cases).toHaveLength(count);
      if (only) expect(cases.sort()).toEqual([...ids].sort());
      if (subject.kind === "main") for (const id of ids) expect(cases).not.toContain(id);
    }));

// Temporary dependency authorized in #1355: the App cannot publish workflow files.
// Keep the full regression and automatically enable it when the owner applies the patch.
// Force the unpatched reproduction with QA_REQUIRE_OWNER_WORKFLOW_PATCH=1.
const workflowSource = await readFile(join(root, ".github/workflows/journeys.yml"), "utf8");
const ownerPatchPending =
  workflowSource.includes('plan --kind "$kind" --platform linux-x64') &&
  workflowSource.includes("plan --kind release --platform macos-arm64") &&
  process.env.QA_REQUIRE_OWNER_WORKFLOW_PATCH !== "1";
const workflowTest = ownerPatchPending ? test.todo : test;
for (const nightly of [false, true])
  workflowTest(`bug #1355: workflow plans prepared identity (nightly=${nightly})`, () =>
    fixture(async (dir) => {
      const workflow = Bun.YAML.parse(
        await readFile(join(root, ".github/workflows/journeys.yml"), "utf8"),
      ) as { jobs: { prepare: { steps: { name?: string; run?: string }[] } } };
      const script = workflow.jobs.prepare.steps.find((s) => s.name === "Plan shards")!.run!;
      const bin = join(dir, "bin");
      await mkdir(bin);
      await mkdir(join(dir, "subject"));
      await writeFile(
        join(dir, "subject/subject-meta.json"),
        JSON.stringify(nightly ? { ...release, kind: "main", assetsDir: "/fixture" } : release),
      );
      await writeFile(
        join(bin, "gh"),
        '#!/bin/sh\ncase "$*" in *tagName*) echo v14.9.3;; *) echo true;; esac\n',
        { mode: 0o755 },
      );
      await writeFile(
        join(bin, "bun"),
        `#!/bin/bash
if [[ "$2" == subject ]]; then
  out=""; while [[ $# -gt 0 ]]; do if [[ "$1" == --out ]]; then out="$2"; fi; shift; done
  mkdir -p "$out"
  printf '%s' '${JSON.stringify({ ...release, tag: "v14.9.3" })}' > "$out/subject-meta.json"
else
  if [[ "$2" == plan ]]; then
    args=("$@"); subject=""; platform=""
    while [[ $# -gt 0 ]]; do
      if [[ "$1" == --subject ]]; then subject="$2"; fi
      if [[ "$1" == --platform ]]; then platform="$2"; fi
      shift
    done
    [[ -n "$subject" ]] || exit 42
    echo "$platform $(cat "$subject/subject-meta.json")" >> "${dir}/planned-subjects"
    exec "${process.execPath}" "\${args[@]}"
  fi
  exec "${process.execPath}" "$@"
fi
`,
        { mode: 0o755 },
      );
      const output = join(dir, "output");
      const proc = Bun.spawn(["bash", "-c", script], {
        cwd: root,
        env: {
          ...process.env,
          PATH: `${bin}:${process.env.PATH}`,
          REPORT_DIR: dir,
          GITHUB_OUTPUT: output,
          GITHUB_REPOSITORY: "fixture/repo",
          EVENT: "workflow_dispatch",
          TARGET: nightly ? "main" : "v14.9.2",
          ONLY: ids.join(","),
          TRIGGER: nightly ? "nightly" : "manual",
        },
        stdout: "pipe",
        stderr: "pipe",
      });
      await new Response(proc.stderr).text();
      expect(await proc.exited).toBe(0);
      const lines = await readFile(output, "utf8");
      expect(
        JSON.parse(
          lines
            .split("\n")
            .find((l) => l.startsWith("linux="))!
            .slice(6),
        ).include,
      ).toEqual(nightly ? [] : [{ shard: 1, suites: suite }]);
      const planned = (await readFile(join(dir, "planned-subjects"), "utf8")).trim().split("\n");
      expect(planned).toHaveLength(2);
      expect(JSON.parse(planned[1]!.slice("macos-arm64 ".length)).tag).toBe(
        nightly ? "v14.9.3" : "v14.9.2",
      );
    }),
  );
