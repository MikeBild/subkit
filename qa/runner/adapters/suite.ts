import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Journey, Suite } from "../core/catalog.ts";
import type { SuiteRun } from "../core/outcome.ts";
import { PLAYWRIGHT_RECEIPT } from "../core/playwright-receipt.ts";
import type { Subject } from "../core/subject.ts";
import { type TeardownReceipt, teardownClean } from "../core/teardown.ts";
import { readJson, runProcess } from "./system.ts";

export interface SuiteContext {
  readonly journeys: readonly Journey[];
  readonly root: string;
  readonly workDir: string;
  readonly subject: Subject;
  readonly subjectEnv: Readonly<Record<string, string>>;
  readonly ports: readonly [number, number, number];
  readonly browser?: string | undefined;
  readonly playwrightModule?: string | undefined;
  readonly only?: readonly string[] | undefined;
}

export interface SuiteExecution {
  readonly run: SuiteRun;
  readonly evidenceDir: string;
  readonly logPath: string;
}

const COMPOSE_OVERRIDE_SUITES = new Set(["http", "cli", "mcp", "cockpit"]);

async function teardownVerified(evidenceDir: string, required: boolean): Promise<boolean> {
  const teardown = (await readJson(join(evidenceDir, "teardown.json"))) as TeardownReceipt | null;
  if (!teardown) return !required;
  return teardownClean(teardown);
}

// Without an `error` in runner.json the reason is the command that stopped the launcher: the last
// one the trace names that is not just a wrapper starting the next script.
async function launcherError(evidenceDir: string, tracePath: string): Promise<string | undefined> {
  const runner = await readJson(join(evidenceDir, "runner.json"));
  const error =
    typeof runner === "object" && runner !== null && !Array.isArray(runner)
      ? (runner as Record<string, unknown>).error
      : undefined;
  if (typeof error === "string" && error.trim()) return error.trim().slice(0, 500);
  const stops = (await readFile(tracePath, "utf8").catch(() => ""))
    .split("\n")
    .filter(Boolean)
    .map((line) => line.replace(/^\d+ /, ""));
  const stop = stops.findLast((line) => !/^\S+:\d+: bash /.test(line)) ?? stops.at(-1);
  return stop?.slice(0, 500);
}

async function requiredFilesPresent(
  evidenceDir: string,
  files: readonly string[] | undefined,
): Promise<boolean> {
  if (!files?.length) return true;
  const present = new Set(await readdir(evidenceDir).catch(() => [] as string[]));
  return files.every((file) => present.has(file));
}

async function desktopReceipt(evidenceDir: string): Promise<unknown> {
  const nightly = join(evidenceDir, "nightly");
  const cases: unknown[] = [];
  for (const id of await readdir(nightly).catch(() => [] as string[])) {
    const result = (await readJson(join(nightly, id, "result.json"))) as Record<
      string,
      unknown
    > | null;
    if (result) cases.push({ ...result, id: result.id ?? id });
  }
  const receipt = {
    teardown: await readJson(join(evidenceDir, "teardown.json")),
    subject: await readJson(join(evidenceDir, "desktop-subject.json")),
    isolation: await readJson(join(evidenceDir, "release-isolation.json")),
    outer_preflight: await readJson(join(evidenceDir, "desktop-outer-preflight.json")),
    preflight: await readJson(join(evidenceDir, "desktop-preflight.json")),
    cases,
  };
  // The hosted artifact allowlist already exports receipts.json.
  await writeFile(join(evidenceDir, "receipts.json"), `${JSON.stringify(receipt, null, 2)}\n`);
  return receipt;
}

export async function executeSuite(
  name: string,
  suite: Suite,
  context: SuiteContext,
): Promise<SuiteExecution> {
  const runtime = join(context.workDir, name);
  const evidenceDir = join(runtime, "evidence");
  const logPath = join(runtime, "suite.log");
  const tracePath = join(runtime, "launcher-trace.log");
  await mkdir(evidenceDir, { recursive: true });
  const [hostPort, dbPort, fixturePort] = context.ports;
  const env: Record<string, string> = {
    ...(process.env as Record<string, string>),
    ...context.subjectEnv,
    QA_RUNTIME: runtime,
    QA_PROJECT: `subkit-journeys-${name.slice(0, 24)}-${randomUUID().slice(0, 18)}`,
    SUBKIT_HOST_PORT: String(hostPort),
    SUBKIT_DB_PORT: String(dbPort),
    QA_FIXTURE_PORT: String(fixturePort),
    BIND_ADDRESS: "127.0.0.1",
    QA_EXECUTION_HOST: "github-actions-journeys",
    QA_STORAGE_EVIDENCE: join(evidenceDir, "storage-phases.jsonl"),
    QA_EVIDENCE: evidenceDir,
    QA_LAUNCHER_TRACE: tracePath,
    BASH_ENV: join(import.meta.dir, "../launcher-trace.sh"),
  };
  delete env.GITHUB_ACTIONS;
  if (context.browser) env.QA_CHROMIUM_EXECUTABLE = context.browser;
  if (context.playwrightModule) env.QA_PLAYWRIGHT_MODULE = context.playwrightModule;
  if (COMPOSE_OVERRIDE_SUITES.has(name))
    env.QA_COMPOSE_OVERRIDE ??= join(context.root, "qa/coverage/recipe-draft-cloud/compose.yml");
  const command = [...suite.command];
  let receiptPath: string | null = null;
  if (suite.kind === "launcher") {
    const reservation = join(evidenceDir, "reservation.json");
    const goals: Record<string, string> = {};
    const docProof: Record<string, string> = {};
    for (const { id, expected, source } of context.journeys) {
      if (expected) goals[id] = expected;
      if (source) docProof[id] = source.line ? `${source.path}:${source.line}` : source.path;
    }
    await writeFile(
      reservation,
      JSON.stringify({
        producer: "Bulk retest",
        ...(context.only?.length ? { selectedCases: context.only } : {}),
        goals,
        doc_proof: docProof,
        release: { commit: context.subject.commit, tag: context.subject.tag },
      }),
    );
    command.push(evidenceDir, reservation);
    receiptPath = join(evidenceDir, "result.json");
  } else if (suite.kind === "receipt") {
    command.push(evidenceDir);
  } else if (suite.kind === "playwright") {
    command.push(evidenceDir);
    if (context.only?.length) env.QA_ONLY = context.only.join(" ");
    receiptPath = join(evidenceDir, PLAYWRIGHT_RECEIPT);
  } else if (suite.kind === "clipper") {
    receiptPath = join(evidenceDir, "receipts.json");
  } else {
    command.push(
      "--budget-seconds",
      String(suite.budgetMinutes * 60),
      ...(context.only?.length ? ["--only", ...context.only] : []),
    );
  }
  const timeoutMs = suite.budgetMinutes * 60_000 + 120_000;
  const result = await runProcess(command, { cwd: context.root, env, timeoutMs, logPath });
  let receipt: unknown = null;
  if (suite.kind === "desktop") receipt = await desktopReceipt(join(runtime, "evidence"));
  else if (receiptPath) receipt = await readJson(receiptPath);
  else
    receipt =
      (await readJson(join(evidenceDir, "spec-results.json"))) ??
      (await readJson(join(evidenceDir, "cases.json")));
  // Exit 77 can supply environment diagnostics, but cannot prove a product verdict.
  if (result.exitCode === 77) {
    const blocked = receipt as {
      status?: string;
      attempts?: { status?: string }[];
      cases?: { status?: string }[];
    } | null;
    receipt =
      suite.kind === "launcher" && blocked?.status === "blocked" && Array.isArray(blocked.attempts)
        ? { ...blocked, attempts: blocked.attempts.filter((row) => row.status === "blocked") }
        : suite.kind === "receipt" && Array.isArray(blocked?.cases)
          ? { cases: blocked.cases.filter((row) => row?.status === "blocked") }
          : null;
  }
  let cleanupVerified = await teardownVerified(evidenceDir, suite.cleanupReceipt === true);
  if (suite.kind === "desktop") {
    const desktop = receipt as {
      cases?: {
        teardown?: {
          profile_removed?: boolean;
          folder_removed?: boolean;
          remaining_pids?: unknown[];
        };
      }[];
    } | null;
    cleanupVerified =
      cleanupVerified &&
      result.exitCode === 0 &&
      !desktop?.cases?.some(
        (row) =>
          row.teardown?.profile_removed === false ||
          row.teardown?.folder_removed === false ||
          Boolean(row.teardown?.remaining_pids?.length),
      );
  }
  const evidenceComplete = await requiredFilesPresent(evidenceDir, suite.requiredFiles);
  return {
    run: {
      exitCode: result.exitCode,
      timedOut: result.timedOut,
      receipt,
      cleanupVerified,
      evidenceComplete,
      launcherError:
        result.exitCode === 0 ? undefined : await launcherError(evidenceDir, tracePath),
    },
    evidenceDir,
    logPath,
  };
}
