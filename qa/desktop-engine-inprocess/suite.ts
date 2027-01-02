// Suite desktop-engine-inprocess (kind "receipt"): the documented exception to item 1 of the
// journey contract in qa/runner/README.md. It runs the subject's *source* (main: this checkout;
// a release: a detached worktree of its tagged commit) instead of its release assets, because the
// journeys run the real SubKit Desktop runner in process against the Engine.
//
// Usage: bun qa/desktop-engine-inprocess/suite.ts <evidence-dir>
// Writes cases.json (one verdict per journey) and teardown.json; exits 77 when the environment
// (source checkout, PostgreSQL in DATABASE_URL or Docker) cannot run it.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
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
  isolateSource,
  JOURNEYS,
  planDatabase,
  planSource,
  receipt,
  type SubjectRelease,
  stopReason,
  teardownReceipt,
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
  if (!url) return { error: "no PostgreSQL is available" };
  const sql = new SQL({ url, max: 1, connectionTimeout: 5 });
  try {
    const rows = (await sql`select datname from pg_database`) as { datname: string }[];
    return { names: new Set(rows.map((row) => row.datname)) };
  } catch (error) {
    return {
      error: `PostgreSQL is not reachable: ${error instanceof Error ? error.message : String(error)}`,
    };
  } finally {
    await sql.close().catch(() => {});
  }
}

const docker = (args: string[]) =>
  spawnSync("docker", args, { encoding: "utf8", timeout: 300_000 });
const container = `desktop-inprocess-${randomBytes(6).toString("hex")}`;
let containerUsed = false;

async function startPostgres(image: string): Promise<{ url: string } | { error: string }> {
  const password = randomBytes(24).toString("hex");
  containerUsed = true;
  const started = docker([
    "run",
    "--detach",
    "--name",
    container,
    "--publish",
    "127.0.0.1::5432",
    "--env",
    "POSTGRES_USER=subkit",
    "--env",
    "POSTGRES_DB=subkit",
    "--env",
    `POSTGRES_PASSWORD=${password}`,
    image,
  ]);
  if (started.status !== 0)
    return {
      error: `PostgreSQL container did not start: ${`${started.stderr}`.trim().slice(0, 300)}`,
    };
  const address = docker(["port", container, "5432/tcp"]).stdout?.split("\n")[0]?.trim();
  if (!address?.startsWith("127.0.0.1:"))
    return { error: "PostgreSQL container has no local port" };
  const url = `postgres://subkit:${password}@${address}/subkit`;
  for (let attempt = 0; ; attempt++) {
    const ready = await databases(url);
    if (!("error" in ready)) return { url };
    if (attempt === 60) return { error: `PostgreSQL container: ${ready.error}` };
    await Bun.sleep(1000);
  }
}

async function teardownOf(worktreeLeft: string | null): Promise<Record<string, unknown>> {
  if (containerUsed) {
    const removed = docker(["rm", "--force", "--volumes", container]);
    const listed = docker(["ps", "--all", "--quiet", "--filter", `name=^/${container}$`]);
    const remaining = listed.status === 0 ? listed.stdout.split("\n").filter(Boolean).length : 1;
    return teardownReceipt({
      databases: [],
      worktree: worktreeLeft,
      container: { removeExit: removed.status ?? 1, remaining },
    });
  }
  const after = await databases(databaseUrl);
  const left =
    "names" in after ? [...after.names].filter((name) => !before.has(name)) : ["(unreadable)"];
  return teardownReceipt({ databases: left, worktree: worktreeLeft });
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

function output(run: { stdout: string; stderr: string }, name: string): string {
  const text = `${run.stdout ?? ""}${run.stderr ?? ""}`.replace(
    /:\/\/[^@\s/]+@/g,
    "://<credentials>@",
  );
  writeFileSync(join(evidence, name), text);
  process.stderr.write(text);
  return text;
}

const blockedAll = (reason: string): Verdict[] =>
  JOURNEYS.map((id) => ({ id, status: "blocked", actual: reason }));

function stop(reason: string): never {
  log(`blocked: ${reason}`);
  finish(blockedAll(reason), {
    database: "external",
    database_started: false,
    remaining_relations: 0,
  });
}

const head = git(["rev-parse", "HEAD"]);
const subject = planSource(release(), head.ok ? head.out : null);
if (subject.kind === "missing") stop(subject.reason);
const plan = isolateSource(subject, head.out, existsSync(join(ROOT, "node_modules")));
const databasePlan = planDatabase(
  process.env.DATABASE_URL,
  readFileSync(join(ROOT, "docker-compose.yml"), "utf8"),
  docker(["version"]).status === 0,
);
if (databasePlan.kind === "missing") stop(databasePlan.reason);
const postgres =
  databasePlan.kind === "external" ? databasePlan : await startPostgres(databasePlan.image);
if ("error" in postgres) {
  log(`blocked: ${postgres.error}`);
  finish(blockedAll(postgres.error), await teardownOf(null));
}
const databaseUrl = postgres.url;
const server = await databases(databaseUrl);
if ("error" in server) {
  log(`blocked: ${server.error}`);
  finish(
    blockedAll(server.error),
    containerUsed ? await teardownOf(null) : { database: "external", remaining_relations: 0 },
  );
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
      finish(blockedAll(reason), await teardownOf(removeWorktree(worktree)));
    }
    const install = spawnSync("bun", ["install", "--frozen-lockfile"], {
      cwd: worktree,
      encoding: "utf8",
    });
    if (install.status !== 0)
      throw new Error(
        stopReason("bun install", install.status ?? install.signal, output(install, "install.log")),
      );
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
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
      LLM_PROVIDER: "mock",
      SKIP_DOCKER: "1",
      TZ: "UTC",
      QA_VERDICTS: verdicts,
      QA_EVIDENCE: evidence,
    },
    timeout: 15 * 60_000,
  });
  const exit = run.status ?? run.signal;
  const printed = output(run, "harness.log");
  log(`harness exited ${exit}`);
  const cases = readVerdicts(verdicts);
  if (cases.length === 0) cases.push(...blockedAll(stopReason("The harness", exit, printed)));
  finish(cases, await teardownOf(worktree ? removeWorktree(worktree) : null));
} catch (error) {
  const reason = error instanceof Error ? error.message : String(error);
  log(`blocked: ${reason}`);
  finish(blockedAll(reason), await teardownOf(worktree ? removeWorktree(worktree) : null));
}

/** Removes the release worktree; returns its path when it is still there. */
function removeWorktree(path: string): string | null {
  git(["worktree", "remove", "--force", path]);
  git(["worktree", "prune"]);
  rmSync(dirname(path), { recursive: true, force: true });
  return existsSync(path) ? path : null;
}
