import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { casesFrom } from "./core/outcome.ts";

const ROOT = resolve(import.meta.dir, "../..");
const TAG = "v14.21.0";
const TIMEOUT = "locator.waitFor: Timeout 10000ms exceeded";

type Step = { readonly id: string; readonly status: string; readonly actual: unknown };
type Case = {
  readonly id: string;
  readonly status: string;
  readonly actual?: unknown;
  readonly steps: readonly Step[];
};
type Files = Readonly<Record<string, unknown>>;

function inFolder<T>(files: Files, work: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), "stopped-suite-"));
  try {
    for (const [name, value] of Object.entries(files))
      writeFileSync(join(dir, name), typeof value === "string" ? value : JSON.stringify(value));
    return work(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function receipt(suite: string, files: Files): readonly Case[] {
  return inFolder({ "release.json": { tag: TAG }, ...files }, (dir) => {
    const run = spawnSync("python3", [join(ROOT, "qa/cloud/first_party.py"), suite, dir, TAG], {
      encoding: "utf8",
      cwd: ROOT,
    });
    expect(run.stderr).toBe("");
    return JSON.parse(run.stdout).cases as Case[];
  });
}

function expectStopNamed(cases: readonly Case[], step: string, error: string) {
  expect(cases.length).toBeGreaterThan(0);
  for (const row of cases) {
    expect(row.status).toBe("inconclusive");
    for (const entry of row.steps) expect(entry.actual).not.toBeNull();
    expect(String(row.actual)).toContain(step);
    expect(String(row.actual)).toContain(error);
  }
  // The runner reads the case, not its steps, for a journey without a verdict.
  for (const row of casesFrom("receipt", { cases }).cases) expect(row.actual).toContain(error);
}

// Every harness records its early stop in its own field.
const STOPPED: readonly (readonly [string, string, unknown, string])[] = [
  [
    "branding",
    "journey.json",
    { goals: [], stoppedAt: "visible theme", error: TIMEOUT },
    "visible theme",
  ],
  [
    "categories",
    "observations.json",
    { cases: {}, failure: { message: TIMEOUT, location: "at cases.mjs:41:3" } },
    "cases.mjs:41:3",
  ],
  [
    "chat-consent",
    "observations.json",
    { diagnostic: { stage: "set Ask before writing", summary: TIMEOUT } },
    "set Ask before writing",
  ],
  [
    "direct-skill-library",
    "journey.json",
    { goals: [], interruption: { stage: "create member", error: TIMEOUT } },
    "create member",
  ],
  [
    "file-data-management",
    "observations.json",
    { cases: [], error: TIMEOUT },
    "before the first case",
  ],
  [
    "installed-cockpit-positive",
    "observations.json",
    { goals: {}, stage: "install", error: TIMEOUT },
    "install",
  ],
  [
    "keyboard-cockpit",
    "observations.json",
    { cases: [], failure: TIMEOUT },
    "before the first case",
  ],
  [
    "operator-remediation",
    "observations.json",
    { goals: [], blocker: TIMEOUT },
    "before the first case",
  ],
  [
    "postgres-recipes",
    "business-receipt.json",
    { cases: [], fixtureError: TIMEOUT },
    "before the first case",
  ],
  [
    "skill-candidate-bulk",
    "observations.json",
    { stage: "generate cedar", error: TIMEOUT },
    "generate cedar",
  ],
  [
    "usage-investigation",
    "observations.json",
    { goals: [], diagnostic: TIMEOUT },
    "before the first case",
  ],
  [
    "runbook-reading",
    "observations.json",
    { goals: [], diagnostic: TIMEOUT },
    "before the first case",
  ],
];

for (const [suite, file, report, step] of STOPPED)
  test(`bug #1799: ${suite} names the step and the error that stopped it`, () => {
    expectStopNamed(
      receipt(suite, { [file]: { release: TAG, ...(report as object) } }),
      step,
      TIMEOUT,
    );
  });

test("bug #1799: a case without an outcome carries the error that ended its suite", () => {
  const [row] = receipt("connector-maintenance", {
    "observations.json": {
      release: TAG,
      observations: [{ label: "cockpit-http-rename-regression", status: "failed" }],
      failure: { type: "TimeoutError", message: TIMEOUT },
    },
  });
  expect(row?.status).toBe("inconclusive");
  expect(String(row?.actual)).toContain("cockpit-http-rename-regression");
  expect(String(row?.actual)).toContain(TIMEOUT);
});

test("bug #1799: a case that recorded its own error carries that error to the runner", () => {
  const [row] = receipt("usage-investigation", {
    "observations.json": {
      release: TAG,
      goals: [{ id: "finance-usage-majority-contributor", status: "needs_review", error: TIMEOUT }],
      diagnostic: "a later stop",
    },
  });
  expect(row?.actual).toBe(`Stopped at finance-usage-majority-contributor: ${TIMEOUT}`);
});

test("bug #1799: a suite whose last control stopped carries that control's error", () => {
  const error = "AssertionError [ERR_ASSERTION]: the grant covers another environment";
  const cases = receipt("held-airtable-graph", {
    "observations.json": {
      release: TAG,
      cases: [
        { id: "held-twin-write", status: "passed_control" },
        { id: "approved-twin-write", status: "blocked", diagnostic: error },
      ],
    },
    "launcher.json": { last_stage: "journey" },
  });
  expectStopNamed(cases, "Stopped at approved-twin-write", error);
});

test("bug #1799: a note on a control that passed is not reported as the stop", () => {
  const cases = receipt("held-airtable-graph", {
    "observations.json": {
      release: TAG,
      cases: [{ id: "held-twin-write", status: "passed_control", reason: "the write was held" }],
    },
  });
  expectStopNamed(cases, "after held-twin-write", "The journey ended without reaching this case");
});

test("bug #1799: a journey that crashed before its first observation reports the crash", () => {
  expectStopNamed(
    receipt("conversation-branch", {
      "journey-stop.json": { stopped_at: "history.mjs:88 await open.click()", error: TIMEOUT },
    }),
    "history.mjs:88",
    TIMEOUT,
  );
});

test("bug #1799: a launcher that never reached its journey reports its stage and last message", () => {
  expectStopNamed(
    receipt("source-pagination", {
      "launcher.json": { last_stage: "engine-readiness", command_exit: 1 },
      "launcher-stderr.txt": "starting\nEngine exited before it was ready\n",
    }),
    "engine-readiness",
    "Engine exited before it was ready",
  );
});

test("bug #1799: task-budget names the stop of a case it never reached", () => {
  inFolder({}, (dir) => {
    const path = join(dir, "observations.json");
    writeFileSync(path, JSON.stringify({ release: TAG, cases: [], error: TIMEOUT }));
    const run = spawnSync("python3", [join(ROOT, "qa/task-budget/receipt.py"), path, TAG], {
      encoding: "utf8",
    });
    expect(run.stderr).toBe("");
    expectStopNamed(JSON.parse(run.stdout).cases, "before the first case", TIMEOUT);
  });
});

test("bug #1799: task-budget names the launcher stage that stopped it before its journey", () => {
  const launcherStop = (files: Files) =>
    inFolder(files, (dir) => {
      const path = join(dir, "observations.json");
      const run = spawnSync("python3", [join(ROOT, "qa/task-budget/receipt.py"), path, TAG], {
        encoding: "utf8",
      });
      expect(run.stderr).toBe("");
      return JSON.parse(run.stdout).cases as Case[];
    });
  const launcher = { last_stage: "compose-dependencies", command_exit: 1 };
  const error = "dependency failed to start: container object-store exited (1)";
  expectStopNamed(
    launcherStop({ "launcher.json": launcher }),
    "Stopped at compose-dependencies",
    "The launcher ended without an error message",
  );
  expectStopNamed(
    launcherStop({ "launcher.json": launcher, "launcher-stderr.txt": `starting\n${error}\n` }),
    "Stopped at compose-dependencies",
    error,
  );
});

test("a stopped suite never publishes credentials", () => {
  const cases = receipt("keyboard-cockpit", {
    "observations.json": {
      release: TAG,
      cases: [],
      failure: `refused wf_live_abc-123 at postgres://qa:secret@127.0.0.1/db with ${"ab12".repeat(16)}`,
    },
  });
  const published = JSON.stringify(cases);
  for (const secret of ["abc-123", "qa:secret", "ab12ab12"])
    expect(published).not.toContain(secret);
  expect(published).toContain("refused");
});

test("bug #1799: a file journey that observed a violation fails instead of staying undecided", () => {
  const cases = receipt("file-data-management", {
    "observations.json": {
      release: TAG,
      cases: [
        {
          id: "file-steward-reclassify-in-reopened-category",
          result: "failed",
          expected: "The reopened category address shows only its files",
          actual: "It shows every file",
        },
        { id: "file-operator-page-through-exact-owner-attachments", result: "unverified" },
      ],
    },
  });
  expect(Object.fromEntries(cases.map((row) => [row.id, row.status]))).toMatchObject({
    "file-steward-reclassify-in-reopened-category": "failed",
    "file-operator-page-through-exact-owner-attachments": "inconclusive",
  });
});

const sqlRun = (id: string, stepError: unknown, decisionStatus = 200) => ({
  id,
  status: "failed",
  decisionStatus,
  before: [[1, 1200]],
  after: [[1, 1200]],
  liveRun: { status: "failed", stepError },
});
const SQL_CASES = [
  "transfer-shipped-one-shot",
  "order-shipped-duplicate-one-shot",
  "export-shipped-one-shot",
];

test("bug #1799: a SQL run the engine refuses after the person allowed it fails its journey", () => {
  const refused = {
    code: "postgres_error",
    message: "Execution authority could not be verified: prepared_effect_unknown; review it.",
  };
  const cases = receipt("postgres-recipes", {
    "business-receipt.json": {
      release: TAG,
      cases: [],
      directControls: SQL_CASES.map((id) => sqlRun(id, refused)),
    },
  });
  expect(cases.map((row) => row.status)).toEqual(["failed", "failed", "failed"]);
});

test("another SQL error without a person's decision stays undecided", () => {
  const cases = receipt("postgres-recipes", {
    "business-receipt.json": {
      release: TAG,
      cases: [],
      directControls: SQL_CASES.slice(0, 2).map((id) =>
        sqlRun(id, { code: "postgres_error", message: "connection refused" }),
      ),
    },
  });
  expect(cases.map((row) => row.status)).toEqual(["inconclusive", "inconclusive", "inconclusive"]);
});

test.each([["workflow-authoring"], ["feedback-offline"]])(
  "%s names no message of a crash, which may quote private text",
  (suite) => {
    const cases = receipt(suite, {
      "journey-stop.json": { stopped_at: "journey.mjs:9 open()", error: "private text" },
    });
    expect(JSON.stringify(cases)).not.toContain("private text");
    for (const row of cases) expect(row.actual).toBeTruthy();
  },
);

test("a suite that reached its verdicts adds no stop", () => {
  const cases = receipt("keyboard-cockpit", {
    "observations.json": {
      release: TAG,
      cases: ["find-existing-note", "save-note-form", "dismiss-destructive-confirmation"].map(
        (goal) => ({ goal, status: "passed" }),
      ),
    },
  });
  expect(cases.map((row) => row.status)).toEqual(["passed", "passed", "passed"]);
  expect(cases.some((row) => "actual" in row)).toBe(false);
});

test("bug #1799: the managed launcher writes a receipt when its suite never starts", () => {
  inFolder({}, (dir) => {
    const run = spawnSync("bash", ["qa/cloud/first-party-managed.sh", "no-such-pack", dir], {
      encoding: "utf8",
      cwd: ROOT,
      env: { ...process.env, QA_RELEASE_TAG: TAG },
    });
    expect(run.status).toBe(2);
    expect(run.stderr).toContain("Unknown journey: no-such-pack");
  });
  const cases = inFolder({ "launcher-stderr.txt": "compose could not pull postgres\n" }, (dir) => {
    const run = spawnSync(
      "python3",
      ["qa/cloud/first_party.py", "--stopped", "branding", dir, TAG, "77"],
      { encoding: "utf8", cwd: ROOT },
    );
    return JSON.parse(run.stdout).cases as Case[];
  });
  for (const row of cases) {
    expect(row.status).toBe("blocked");
    expect(row.actual).toBe("Stopped at launcher: compose could not pull postgres");
  }
});

test("bug #1799: the managed launcher records an uncaught journey error with its harness line", () => {
  inFolder({}, (dir) => {
    mkdirSync(join(dir, "qa"));
    const harness = join(dir, "qa", "journey.mjs");
    writeFileSync(
      harness,
      "const open = async () => { throw new Error('Timeout wf_live_abc-123'); };\nawait open('Overview').catch(error => {\n  // Playwright names files without a URL scheme.\n  error.stack = error.stack.replaceAll('file://', '');\n  throw error;\n});\n",
    );
    const stop = join(dir, "journey-stop.json");
    const run = spawnSync("node", [harness], {
      encoding: "utf8",
      env: {
        ...process.env,
        QA_STOP_FILE: stop,
        NODE_OPTIONS: `--import=${join(ROOT, "qa/cloud/journey-stop.mjs")}`,
      },
    });
    expect(run.status).not.toBe(0);
    expect(existsSync(stop)).toBe(true);
    const recorded = JSON.parse(readFileSync(stop, "utf8"));
    expect(recorded.stopped_at).toContain("journey.mjs:2");
    expect(recorded.stopped_at).toContain("open('Overview')");
    expect(recorded.error).toContain("Timeout");
  });
  expect(readFileSync(join(ROOT, "qa/cloud/first-party-managed.sh"), "utf8")).toContain(
    "qa/cloud/journey-stop.mjs",
  );
});
