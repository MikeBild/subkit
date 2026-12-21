// Suite desktop-engine-inprocess (kind "receipt"): the documented exception to item 1 of the
// journey contract in qa/runner/README.md. It runs the subject's *source* (main: this checkout;
// a release: a detached worktree of its tagged commit) instead of its release assets, because the
// journeys run the real SubKit Desktop runner in process against the Engine.
//
// Usage: bun qa/desktop-engine-inprocess/suite.ts <evidence-dir>
// Writes cases.json (one verdict per journey) and teardown.json; exits 77 when the environment
// (source checkout, PostgreSQL in DATABASE_URL) cannot run it.
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { SQL } from "bun";
import {
  exitCodeOf,
  JOURNEYS,
  planSource,
  receipt,
  type SubjectRelease,
  type Verdict,
} from "./core.ts";

const HERE = dirname(new URL(import.meta.url).pathname);
const ROOT = resolve(HERE, "../..");
const HARNESS = "qa/desktop-engine-inprocess/chat-device-status.harness.ts";
const evidence = resolve(
  process.argv[2] ?? process.env.QA_EVIDENCE ?? join(tmpdir(), "desktop-engine-inprocess"),
);
mkdirSync(evidence, { recursive: true });
const log = (message: string) => process.stderr.write(`[desktop-engine-inprocess] ${message}\n`);

function git(args: string[], cwd = ROOT): { ok: boolean; out: string } {
  const run = spawnSync("git", args, { cwd, encoding: "utf8" });
  return { ok: run.status === 0, out: `${run.stdout ?? ""}${run.stderr ?? ""}`.trim() };
}

function release(): SubjectRelease | null {
  try {
    return JSON.parse(process.env.QA_RELEASE ?? "") as SubjectRelease;
  } catch {
    return null;
  }
}

/** The databases on the server; the harness creates and drops its own disposable one. */
async function databases(
  url: string | undefined,
): Promise<{ names: Set<string> } | { error: string }> {
  if (!url) return { error: "DATABASE_URL is not set, so no PostgreSQL is available" };
  const sql = new SQL({ url, max: 1, connectionTimeout: 5 });
  try {
    const rows = (await sql`select datname from pg_database`) as { datname: string }[];
    return { names: new Set(rows.map((row) => row.datname)) };
  } catch (error) {
    return {
      error: `PostgreSQL in DATABASE_URL is not reachable: ${error instanceof Error ? error.message : String(error)}`,
    };
  } finally {
    await sql.close().catch(() => {});
  }
}

/** Teardown in the runner's external-database form: everything this suite created is gone. */
async function teardownOf(
  before: Set<string>,
  worktreeLeft: string | null,
): Promise<Record<string, unknown>> {
  const after = await databases(process.env.DATABASE_URL);
  const left =
    "names" in after ? [...after.names].filter((name) => !before.has(name)) : ["(unreadable)"];
  return {
    database: "external",
    remaining_relations: left.length + (worktreeLeft ? 1 : 0),
    remaining_databases: left,
    remaining_worktree: worktreeLeft,
  };
}

function readVerdicts(path: string): Verdict[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Verdict);
}

function finish(cases: readonly Verdict[], teardown: Record<string, unknown>): never {
  const body = receipt(JOURNEYS, cases, "The harness wrote no verdict for this journey");
  writeFileSync(join(evidence, "cases.json"), `${JSON.stringify(body, null, 2)}\n`);
  writeFileSync(join(evidence, "teardown.json"), `${JSON.stringify(teardown, null, 2)}\n`);
  for (const row of body.cases) log(`${row.id}: ${row.status}`);
  process.exit(exitCodeOf(body.cases));
}

const blockedAll = (reason: string): Verdict[] =>
  JOURNEYS.map((id) => ({ id, status: "blocked", actual: reason }));

const head = git(["rev-parse", "HEAD"]);
const plan = planSource(release(), head.ok ? head.out : null);
const server = await databases(process.env.DATABASE_URL);
if (plan.kind === "missing" || "error" in server) {
  const reason = plan.kind === "missing" ? plan.reason : "error" in server ? server.error : "";
  log(`blocked: ${reason}`);
  finish(blockedAll(reason), {
    database: "external",
    database_started: false,
    remaining_relations: 0,
  });
}
const before = server.names;

let source = ROOT;
let worktree: string | null = null;
try {
  if (plan.kind === "worktree") {
    worktree = join(mkdtempSync(join(process.env.QA_RUNTIME ?? tmpdir(), "source-")), "subkit");
    const added = git(["worktree", "add", "--detach", worktree, plan.commit]);
    if (!added.ok) {
      const reason = `The subject commit ${plan.commit} could not be checked out: ${added.out}`;
      finish(blockedAll(reason), await teardownOf(before, removeWorktree(worktree)));
    }
    const install = spawnSync("bun", ["install", "--frozen-lockfile"], {
      cwd: worktree,
      stdio: "inherit",
    });
    if (install.status !== 0) throw new Error(`bun install failed in the source of ${plan.commit}`);
    // The harness belongs to the QA checkout; it runs inside the subject's source tree.
    mkdirSync(join(worktree, dirname(HARNESS)), { recursive: true });
    for (const file of ["chat-device-status.harness.ts", "core.ts"])
      copyFileSync(join(HERE, file), join(worktree, dirname(HARNESS), file));
    source = worktree;
  }
  log(
    `source ${plan.kind === "worktree" ? `worktree of ${plan.commit}` : `checkout at ${head.out}`}`,
  );
  const verdicts = join(evidence, "verdicts.jsonl");
  rmSync(verdicts, { force: true });
  const run = spawnSync("bun", ["test", "--timeout", "120000", `./${HARNESS}`], {
    cwd: source,
    stdio: ["ignore", "inherit", "inherit"],
    env: {
      ...process.env,
      LLM_PROVIDER: "mock",
      SKIP_DOCKER: "1",
      TZ: "UTC",
      QA_VERDICTS: verdicts,
      QA_EVIDENCE: evidence,
    },
    timeout: 15 * 60_000,
  });
  log(`harness exited ${run.status ?? run.signal}`);
  const cases = readVerdicts(verdicts);
  if (cases.length === 0)
    cases.push(
      ...blockedAll(`The harness exited ${run.status ?? run.signal} before it judged a journey`),
    );
  finish(cases, await teardownOf(before, worktree ? removeWorktree(worktree) : null));
} catch (error) {
  const reason = error instanceof Error ? error.message : String(error);
  log(`blocked: ${reason}`);
  finish(blockedAll(reason), await teardownOf(before, worktree ? removeWorktree(worktree) : null));
}

/** Removes the release worktree; returns its path when it is still there. */
function removeWorktree(path: string): string | null {
  git(["worktree", "remove", "--force", path]);
  git(["worktree", "prune"]);
  rmSync(dirname(path), { recursive: true, force: true });
  return existsSync(path) ? path : null;
}
