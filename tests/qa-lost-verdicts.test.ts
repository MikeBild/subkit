import { afterEach, beforeEach, expect, test } from "bun:test";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { type Catalog, parseCatalog } from "../qa/runner/core/catalog.ts";

const root = resolve(import.meta.dir, "..");
const catalog: Catalog = parseCatalog(
  JSON.parse(await readFile(join(root, "qa/journeys/catalog.json"), "utf8")),
);
const journeysOf = (suite: string) =>
  catalog.journeys
    .filter((row) => row.suite === suite && row.status === "automated" && !row.releaseTarget)
    .map((row) => row.id);
const [first, second, healthy] = Object.entries(catalog.suites)
  .filter(([name, suite]) => suite.platform === "linux-x64" && journeysOf(name).length > 0)
  .map(([name]) => name) as [string, string, string];

interface Step {
  readonly name?: string;
  readonly run?: string;
  readonly uses?: string;
  readonly env?: Record<string, string>;
  readonly with?: { readonly name?: string; readonly path?: string };
}
interface Issue {
  readonly number: number;
  readonly state: "open" | "closed";
  readonly title: string;
  readonly body: string;
  readonly labels: readonly { readonly name: string }[];
  readonly comments: readonly string[];
}
interface Store {
  readonly issues: readonly Issue[];
  readonly artifacts: readonly { readonly name: string; readonly run: number }[];
}

const GH = `
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const dir = process.env.GH_STORE;
const file = join(dir, "store.json");
const store = JSON.parse(readFileSync(file, "utf8"));
const args = process.argv.slice(2);
const flag = (...names) => { const at = args.findIndex((arg) => names.includes(arg)); return at < 0 ? undefined : args[at + 1]; };
const path = args.find((arg) => arg.startsWith("repos/")) ?? "";
const issue = store.issues.find((entry) => entry.number === Number(args[2]));
if (args[0] === "api" && path.includes("/issues?")) {
  const label = new URL("https://x/" + path).searchParams.get("labels");
  console.log(JSON.stringify([store.issues.filter((entry) => entry.labels.some((row) => row.name === label))]));
} else if (args[0] === "api" && path.includes("/actions/artifacts?")) {
  const name = new URL("https://x/" + path).searchParams.get("name");
  const artifacts = store.artifacts.filter((entry) => entry.name === name).map((entry, index) => ({
    id: index + 1, name, expired: false, created_at: new Date(entry.run * 1000).toISOString(),
    workflow_run: { id: entry.run, repository_id: 1, head_repository_id: 1 } }));
  console.log(JSON.stringify({ total_count: artifacts.length, artifacts: artifacts.reverse() }));
} else if (args[0] === "run" && args[1] === "download") {
  const from = join(dir, "artifacts", args[2], flag("-n", "--name"));
  const to = flag("-D", "--dir");
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(from)) copyFileSync(join(from, name), join(to, name));
} else if (args[0] === "issue" && args[1] === "create") {
  const number = 900 + store.issues.length;
  const labels = args.flatMap((arg, index) => (arg === "--label" ? [{ name: args[index + 1] }] : []));
  store.issues.push({ number, state: "open", title: flag("--title"), body: flag("--body"), labels, comments: [] });
  console.log("https://github.com/MikeBild/subkit/issues/" + number);
} else if (args[0] === "issue" && issue) {
  if (args[1] === "edit") issue.body = flag("--body") ?? issue.body;
  else if (args[1] === "comment") issue.comments.push(flag("--body"));
  else if (args[1] === "close") issue.state = "closed";
  else if (args[1] === "reopen") issue.state = "open";
  else throw new Error("unexpected gh " + args.join(" "));
} else throw new Error("unexpected gh " + args.join(" "));
writeFileSync(file, JSON.stringify(store));
`;

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "lost-verdicts-"));
  await mkdir(join(dir, "bin"));
  await writeFile(join(dir, "store.json"), JSON.stringify({ issues: [], artifacts: [] }));
  await writeFile(join(dir, "gh.mjs"), GH);
  await writeFile(
    join(dir, "bin/gh"),
    `#!/bin/sh\nexec "${process.execPath}" "${join(dir, "gh.mjs")}" "$@"\n`,
    { mode: 0o755 },
  );
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const store = async () => JSON.parse(await readFile(join(dir, "store.json"), "utf8")) as Store;

const passed = (suite: string) => ({
  suite,
  outcome: "passed",
  reason: "Every journey passed with readback",
  cases: journeysOf(suite).map((id) => ({ id, status: "passed" })),
});
const lost = (suite: string, reason: string, outcome: "blocked" | "inconclusive" = "blocked") => ({
  suite,
  outcome,
  reason,
  cases: journeysOf(suite).map((id) => ({ id, status: outcome })),
});

async function report(id: number, reports: readonly unknown[]) {
  const workflow = Bun.YAML.parse(
    await readFile(join(root, ".github/workflows/journeys.yml"), "utf8"),
  ) as { jobs: Record<string, { steps: Step[] }> };
  const reportDir = join(dir, `run-${id}`);
  const shard = join(reportDir, "reports/journeys-linux-1-attempt-1");
  await mkdir(shard, { recursive: true });
  await writeFile(join(shard, "reports.json"), JSON.stringify(reports));
  const summary = join(reportDir, "summary.md");
  await writeFile(summary, "");
  const context: Record<string, string> = {
    "github.token": "synthetic",
    "needs.prepare.outputs.target": "main",
    "needs.prepare.outputs.trigger": "nightly",
    "needs.prepare.outputs.retest": "",
    "needs.prepare.outputs.desktop_target": "v14.12.4",
    "needs.prepare.outputs.desktop_commit": "",
    "needs.prepare.outputs.desktop_missing": "",
    "needs.prepare.outputs.driver": "",
    "needs.prepare.outputs.linux": JSON.stringify({
      include: [{ shard: 1, suites: [first, second, healthy].join(",") }],
    }),
    "needs.prepare.outputs.desktop": JSON.stringify({ include: [] }),
    "fromJSON(needs.prepare.outputs.linux).include[0] != null": "true",
    "needs.linux.result": "success",
    "fromJSON(needs.prepare.outputs.desktop).include[0] != null": "false",
    "needs.desktop.result": "skipped",
    "env.REPORT_DIR": reportDir,
  };
  const fill = (value: string) =>
    value.replace(/\$\{\{ (.*?) \}\}/g, (_, expression: string) => {
      const known = context[expression];
      if (known === undefined) throw new Error(`No fixture value for ${expression}`);
      return known;
    });
  let status = 0;
  let output = "";
  for (const step of workflow.jobs.report!.steps) {
    if (step.uses?.startsWith("actions/upload-artifact@")) {
      const target = join(dir, "artifacts", String(id), step.with!.name!);
      const source = fill(step.with!.path!.trim());
      await mkdir(target, { recursive: true });
      await copyFile(source, join(target, basename(source)));
      const current = await store();
      await writeFile(
        join(dir, "store.json"),
        JSON.stringify({
          ...current,
          artifacts: [...current.artifacts, { name: step.with!.name!, run: id }],
        }),
      );
    }
    if (!step.run) continue;
    const child = Bun.spawn(["bash", "-c", step.run], {
      cwd: root,
      stdout: "pipe",
      stderr: "pipe",
      env: {
        PATH: `${join(dir, "bin")}:${process.env.PATH}`,
        GH_STORE: dir,
        REPORT_DIR: reportDir,
        GITHUB_STEP_SUMMARY: summary,
        GITHUB_REPOSITORY: "MikeBild/subkit",
        GITHUB_SERVER_URL: "https://github.com",
        GITHUB_RUN_ID: String(id),
        GITHUB_RUN_ATTEMPT: "1",
        GITHUB_SHA: "fixture",
        ...Object.fromEntries(
          Object.entries(step.env ?? {}).map(([key, value]) => [key, fill(value)]),
        ),
      },
    });
    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    output += stdout + stderr;
    status ||= code;
  }
  return { status, output, summary: await readFile(summary, "utf8"), ...(await store()) };
}

test("bug #1788: a suite without a verdict in two runs in a row is named in one issue", async () => {
  const reports = [
    lost(first, "The suite exited 1 without a receipt"),
    passed(second),
    passed(healthy),
  ];
  const one = await report(101, reports);
  expect(one).toMatchObject({ status: 0, issues: [] });
  expect(one.summary.split("\n").slice(0, 4).join("\n")).toContain(
    "1 of 3 suites without a verdict",
  );

  const two = await report(102, reports);
  expect(two.status).toBe(0);
  expect(two.issues).toHaveLength(1);
  expect(two.issues[0]!.state).toBe("open");
  expect(two.issues[0]!.body).toContain(first);
  for (const journey of journeysOf(first)) expect(two.issues[0]!.body).toContain(`\`${journey}\``);
  expect(two.issues[0]!.body).toContain("The suite exited 1 without a receipt");
  expect(two.issues[0]!.body).not.toContain(`\`${healthy}\``);
});

test("bug #1788: later runs update the same issue and close it once every suite has a verdict", async () => {
  await report(101, [lost(first, "No receipt"), passed(second), passed(healthy)]);
  await report(102, [lost(first, "No receipt"), lost(second, "Port in use"), passed(healthy)]);
  const third = await report(103, [
    lost(first, "The suite exceeded its time budget"),
    lost(second, "The suite could not verify its engine log", "inconclusive"),
    passed(healthy),
  ]);
  expect(third.issues).toHaveLength(1);
  expect(third.issues[0]!.body).toContain("The suite exceeded its time budget");
  expect(third.issues[0]!.body).toContain("The suite could not verify its engine log");

  const fourth = await report(104, [
    passed(first),
    lost(second, "The suite could not verify its engine log", "inconclusive"),
    passed(healthy),
  ]);
  expect(fourth.issues).toHaveLength(1);
  expect(fourth.issues[0]!.state).toBe("open");
  expect(fourth.issues[0]!.body).not.toContain(`\`${first}\``);

  const fifth = await report(105, [passed(first), passed(second), passed(healthy)]);
  expect(fifth.issues).toHaveLength(1);
  expect(fifth.issues[0]!.state).toBe("closed");

  await report(106, [lost(first, "No receipt"), passed(second), passed(healthy)]);
  const again = await report(107, [lost(first, "No receipt"), passed(second), passed(healthy)]);
  expect(again.issues).toHaveLength(1);
  expect(again.issues[0]!.state).toBe("open");
});

test("bug #1788: a planned suite that no shard reported counts as without a verdict", async () => {
  await report(101, [passed(first), passed(second)]);
  const two = await report(102, [passed(first), passed(second)]);
  expect(two.issues).toHaveLength(1);
  expect(two.issues[0]!.body).toContain(`\`${healthy}\``);
});
