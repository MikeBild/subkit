import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// Issue #1465: closing a found-by-qa issue runs the workflow's Plan shards and Summarize steps with
// the issue-close inputs (event issues, target main, trigger manual). These tests run both scripts
// unchanged; only `gh` and the release download in `bun qa/runner/cli.ts subject` are replaced.
// The workflow is read with qa/runner/workflow-patches/1465-desktop-retest.patch applied.

const root = resolve(import.meta.dir, "../..");
const desktopCase = "desktop-create-workspace-signs-in-through-browser";
const linuxCase = "cockpit-skills-category-inventory-filter-b";
const fix = "f".repeat(40);
const signedCommit = "4".repeat(40);
const olderCommit = "3".repeat(40);
const main = {
  kind: "main",
  tag: "v14.12.4-main.732f478f2fff",
  version: "14.12.4",
  commit: "7".repeat(40),
  engineImage: "fixture",
  artifactSha256: "a".repeat(64),
  assetDigests: {},
  assetsDir: "/fixture",
};

interface Closure {
  readonly labels?: readonly string[];
  readonly closer?: unknown;
  /** Status GitHub's compare API reports for fix...release. */
  readonly compare?: "ahead" | "identical" | "behind" | "diverged";
  readonly signed?: boolean;
}

type Steps = { name?: string; run?: string }[];
const PATCH = join(root, "qa/runner/workflow-patches/1465-desktop-retest.patch");

/**
 * The factory cannot push workflow files, so the owner applies PATCH to journeys.yml. Until then the
 * tests run the workflow as it will be after that patch; once it is applied they run the file itself.
 */
async function patchedWorkflow(): Promise<string> {
  const current = await readFile(join(root, ".github/workflows/journeys.yml"), "utf8");
  if (current.includes("cli.ts desktop-retest")) return current;
  return withDir(async (dir) => {
    await mkdir(join(dir, ".github/workflows"), { recursive: true });
    await writeFile(join(dir, ".github/workflows/journeys.yml"), current);
    const proc = Bun.spawn(["git", "apply", PATCH], { cwd: dir, stderr: "pipe" });
    const [err, code] = await Promise.all([new Response(proc.stderr).text(), proc.exited]);
    expect({ code, err }).toEqual({ code: 0, err: "" });
    return readFile(join(dir, ".github/workflows/journeys.yml"), "utf8");
  });
}

async function workflowStep(job: string, name: string): Promise<string> {
  const workflow = Bun.YAML.parse(await patchedWorkflow()) as {
    jobs: Record<string, { steps: Steps }>;
  };
  return workflow.jobs[job]!.steps.find((step) => step.name === name)!.run!;
}

async function withDir<T>(run: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "desktop-retest-"));
  try {
    return await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function stubs(dir: string, closure: Closure) {
  const bin = join(dir, "bin");
  await mkdir(bin);
  const closed = JSON.stringify({
    data: {
      repository: {
        issue: {
          labels: { nodes: ["found-by-qa", ...(closure.labels ?? [])].map((name) => ({ name })) },
          timelineItems: {
            nodes: [
              { closer: "closer" in closure ? closure.closer : { mergeCommit: { oid: fix } } },
            ],
          },
        },
      },
    },
  });
  const signed = closure.signed ?? true;
  const assets = JSON.stringify({
    assets: (signed ? ["latest-mac.yml", "subkit-desktop-mac-arm64.dmg"] : ["subkit.tar.gz"]).map(
      (name) => ({ name }),
    ),
  });
  await writeFile(join(dir, "closed.json"), closed);
  await writeFile(join(dir, "assets.json"), assets);
  await writeFile(
    join(bin, "gh"),
    `#!/bin/bash
echo "gh $*" >> "${dir}/gh-calls"
case "$*" in
  "api graphql"*) cat "${dir}/closed.json" ;;
  "release list"*) echo '[{"tagName":"v14.12.4"},{"tagName":"v14.12.3"}]' ;;
  "release view"*"-q"*) echo ${signed} ;;
  "release view"*) cat "${dir}/assets.json" ;;
  *"commits/v14.12.4"*) echo ${signedCommit} ;;
  *"commits/v14.12.3"*) echo ${olderCommit} ;;
  *compare*) echo ${closure.compare ?? "ahead"} ;;
  *) echo "unexpected gh $*" >&2; exit 9 ;;
esac
`,
    { mode: 0o755 },
  );
  await writeFile(
    join(bin, "bun"),
    `#!/bin/bash
if [[ "$2" == subject ]]; then
  out=""; target=""
  while [[ $# -gt 0 ]]; do
    [[ "$1" == --out ]] && out="$2"
    [[ "$1" == --target ]] && target="$2"
    shift
  done
  commit=${signedCommit}; [[ "$target" == v14.12.3 ]] && commit=${olderCommit}
  mkdir -p "$out"
  printf '{"kind":"release","tag":"%s","version":"%s","commit":"%s","engineImage":"fixture","artifactSha256":"${"a".repeat(64)}","assetDigests":{}}' \\
    "$target" "\${target#v}" "$commit" > "$out/subject-meta.json"
  exit 0
fi
exec "${process.execPath}" "$@"
`,
    { mode: 0o755 },
  );
  return bin;
}

async function planShards(only: string, closure: Closure) {
  const script = await workflowStep("prepare", "Plan shards");
  return withDir(async (dir) => {
    const bin = await stubs(dir, closure);
    await mkdir(join(dir, "subject"));
    await writeFile(join(dir, "subject/subject-meta.json"), JSON.stringify(main));
    const output = join(dir, "output");
    await writeFile(output, "");
    const proc = Bun.spawn(["bash", "-c", script], {
      cwd: root,
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        REPORT_DIR: dir,
        GITHUB_OUTPUT: output,
        GITHUB_REPOSITORY: "fixture/repo",
        EVENT: "issues",
        ISSUE: "1450",
        TARGET: "main",
        ONLY: only,
        TRIGGER: "manual",
      },
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stdout, stderr, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    const outputs = Object.fromEntries(
      (await readFile(output, "utf8"))
        .split("\n")
        .filter(Boolean)
        .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]),
    ) as Record<string, string>;
    const calls = await readFile(join(dir, "gh-calls"), "utf8").catch(() => "");
    return { code, stdout, stderr, outputs, calls };
  });
}

const include = (matrix: string | undefined) =>
  (JSON.parse(matrix ?? "{}") as { include: unknown[] }).include;
const head = (
  await new Response(
    Bun.spawn(["git", "rev-parse", "HEAD"], { cwd: root, stdout: "pipe" }).stdout,
  ).text()
).trim();

test("issue #1465: closing a Desktop-only issue plans one macOS shard on the signed release with the fix", async () => {
  const run = await planShards(desktopCase, { compare: "ahead" });
  expect({ code: run.code, stderr: run.code ? run.stderr : "" }).toEqual({ code: 0, stderr: "" });
  expect(include(run.outputs.linux)).toEqual([]);
  expect(include(run.outputs.desktop)).toEqual([{ shard: 1, suites: "desktop-nightly" }]);
  expect(run.outputs.desktop_target).toBe("v14.12.4");
  expect(run.outputs.desktop_commit).toBe(signedCommit);
  expect(run.outputs.desktop_missing).toBe("");
  expect(run.outputs.driver).toBe(head);
  expect(run.stdout).toContain("::notice title=desktop-retest-subject::");
  expect(run.stdout).toContain("contains-fix");
  expect(run.calls).toContain(`compare/${fix}...${signedCommit}`);
});

test("issue #1465: a driver-only closure retests on the latest signed release", async () => {
  const run = await planShards(desktopCase, { labels: ["retest:driver-only"], compare: "behind" });
  expect(run.code).toBe(0);
  expect(include(run.outputs.desktop)).toEqual([{ shard: 1, suites: "desktop-nightly" }]);
  expect(run.outputs.desktop_target).toBe("v14.12.4");
  expect(run.outputs.desktop_commit).toBe(signedCommit);
  expect(run.stdout).toContain("driver-only");
  expect(run.calls).not.toContain("compare/");
});

for (const [label, closure, prerequisite] of [
  ["no signed release contains the fix", { compare: "behind" }, "signed-release-with-fix"],
  ["no release carries a signed build", { signed: false }, "signed-release"],
  ["the closure names no fix commit", { closer: null }, "fix-identity"],
] as const)
  test(`issue #1465: missing signed subject when ${label}`, async () => {
    const run = await planShards(desktopCase, closure);
    expect(run.code).toBe(0);
    expect(include(run.outputs.linux)).toEqual([]);
    expect(include(run.outputs.desktop)).toEqual([]);
    expect(run.outputs.desktop_target).toBe("main");
    expect(run.outputs.desktop_missing!.startsWith(`${prerequisite}: `)).toBe(true);
    expect(run.stdout).toContain(
      `::error title=desktop-signed-subject-missing::${desktopCase} on #1450: ${prerequisite}`,
    );
  });

test("issue #1465: closing a Linux issue keeps the Linux retest and asks nothing about Desktop", async () => {
  const run = await planShards(linuxCase, {});
  expect(run.code).toBe(0);
  expect(include(run.outputs.linux)).toEqual([
    { shard: 1, suites: "launcher-cockpit-skills-inventory-b" },
  ]);
  expect(include(run.outputs.desktop)).toEqual([]);
  expect(run.outputs.desktop_target).toBe("main");
  expect(run.outputs.desktop_missing).toBe("");
  expect(run.calls).not.toContain("graphql");
  expect(run.calls).not.toContain("release list");
});

async function summarize(env: Record<string, string>) {
  const script = await workflowStep("report", "Summarize");
  return withDir(async (dir) => {
    const summary = join(dir, "summary.md");
    const proc = Bun.spawn(["bash", "-c", script], {
      cwd: root,
      env: {
        ...process.env,
        REPORT_DIR: dir,
        GITHUB_STEP_SUMMARY: summary,
        GITHUB_SHA: head,
        TARGET: "main",
        TRIGGER: "manual",
        RETEST: `1450:${desktopCase}`,
        DESKTOP_TARGET: "main",
        DESKTOP_COMMIT: "",
        DESKTOP_MISSING: "",
        DRIVER: head,
        LINUX_PLANNED: "false",
        LINUX_RESULT: "skipped",
        DESKTOP_PLANNED: "false",
        DESKTOP_RESULT: "skipped",
        ...env,
      },
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stdout, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
    return { code, stdout, summary: await readFile(summary, "utf8").catch(() => "") };
  });
}

test("issue #1465: the summary names the missing signed subject and keeps the missing-report guard", async () => {
  const run = await summarize({
    DESKTOP_MISSING: `signed-release-with-fix: no signed Desktop release contains fix ${fix} yet`,
  });
  expect(run.code).toBe(1);
  expect(run.stdout).toContain(
    "::error title=desktop-signed-subject-missing::signed-release-with-fix",
  );
  expect(run.stdout).toContain("::error title=journeys-retest-missing::");
  expect(run.summary).toContain("Desktop retest prerequisite missing: signed-release-with-fix");
});

test("issue #1465: a retest without a report still fails without a Desktop prerequisite message", async () => {
  const run = await summarize({});
  expect(run.code).toBe(1);
  expect(run.stdout).toContain("::error title=journeys-retest-missing::");
  expect(run.stdout).not.toContain("desktop-signed-subject-missing");
});

test("issue #1465: the workflow patch also binds the Desktop job to the plan and its retest", async () => {
  const workflow = Bun.YAML.parse(await patchedWorkflow()) as {
    jobs: Record<string, { steps: Steps }>;
  };
  const steps = workflow.jobs.desktop!.steps;
  const resolve = steps.find((step) => step.name === "Resolve the signed Desktop release")!.run!;
  expect(resolve).toContain('[[ "$(git rev-parse HEAD)" == "$DRIVER" ]]');
  expect(resolve).toContain("desktop-subject-mismatch");
  const run = steps.find((step) => step.name === "Run Desktop journeys")!.run!;
  expect(run).toContain(`\${RETEST:+--retest "$RETEST"}`);
});
