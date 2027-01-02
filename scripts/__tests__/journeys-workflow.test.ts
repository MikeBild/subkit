import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

type Step = {
  id?: string;
  name?: string;
  run?: string;
  env?: Record<string, string>;
  uses?: string;
  if?: string;
  with?: { name?: string; path?: string; overwrite?: boolean };
};
type Job = {
  needs?: string | string[];
  if?: string;
  permissions?: Record<string, string>;
  outputs?: Record<string, string>;
  steps?: Step[];
};

const ROOT = join(import.meta.dir, "..", "..");
const workflow = Bun.YAML.parse(
  readFileSync(join(ROOT, ".github/workflows/journeys.yml"), "utf8"),
) as { jobs: Record<string, Job> };
const jobs = workflow.jobs;

const needsOf = (name: string): string[] => {
  const needs = jobs[name]?.needs;
  return needs === undefined ? [] : Array.isArray(needs) ? needs : [needs];
};

const ancestorsOf = (name: string): Set<string> => {
  const seen = new Set<string>();
  const visit = (job: string) => {
    for (const parent of needsOf(job)) {
      if (seen.has(parent)) continue;
      seen.add(parent);
      visit(parent);
    }
  };
  visit(name);
  return seen;
};

const STATUS_CHECK = /\b(always|cancelled|success|failure)\(\)/;

describe("journeys workflow wiring", () => {
  test("both journey jobs keep the evidence of failed journeys", () => {
    for (const name of ["linux", "desktop"]) {
      const upload = jobs[name]?.steps?.find((step) => step.with?.name?.startsWith("journeys-"));
      expect(upload?.if).toBe("always()");
      expect(upload?.with?.path).toContain("/run/failed-evidence/\n");
    }
  });

  test("Linux retains the CLI setup teardown receipt even on failure", () => {
    const uploads = jobs.linux?.steps?.filter((step) =>
      step.uses?.startsWith("actions/upload-artifact@"),
    );
    expect(uploads).toHaveLength(1);
    const upload = uploads?.[0];
    const shard = `journeys-linux-\${{ matrix.shard }}`;
    expect([shard, `${shard}-attempt-\${{ github.run_attempt }}`]).toContain(upload?.with?.name);
    expect(upload?.if).toBe("always()");
    const files = upload?.with?.path?.trim().split("\n") ?? [];
    expect(files.filter((file) => file.endsWith("/teardown.json"))).toEqual([
      `\${{ env.REPORT_DIR }}/run/cli-setup-category/evidence/teardown.json`,
    ]);
  });

  test("every job behind a job that can be skipped checks status itself instead of inheriting the skip", () => {
    const offenders = Object.keys(jobs).filter((name) => {
      const conditionalAncestors = [...ancestorsOf(name)].filter((job) => jobs[job]?.if);
      return conditionalAncestors.length > 0 && !STATUS_CHECK.test(jobs[name]?.if ?? "");
    });
    expect(offenders).toEqual([]);
  });

  test.each(["linux", "desktop"])(
    "%s runs only after prepare succeeded and gates on a prepare output that a step writes",
    (name) => {
      const job = jobs[name];
      expect(needsOf(name)).toContain("prepare");
      expect(job?.if).toContain("!cancelled()");
      expect(job?.if).toContain("needs.prepare.result == 'success'");
      const referenced = [...(job?.if ?? "").matchAll(/needs\.prepare\.outputs\.([\w-]+)/g)].map(
        (match) => match[1] ?? "",
      );
      expect(referenced).toEqual([name]);
      const mapping = jobs.prepare?.outputs?.[name] ?? "";
      const source = mapping.match(/^\$\{\{ steps\.([\w-]+)\.outputs\.([\w-]+) \}\}$/);
      expect(source).not.toBeNull();
      const [, stepId, output] = source ?? [];
      const step = jobs.prepare?.steps?.find((candidate) => candidate.id === stepId);
      expect(step?.run).toContain(`echo "${output}=`);
    },
  );

  test("report needs both matrices and fails with a reason when a planned matrix did not run", () => {
    expect(needsOf("report")).toEqual(expect.arrayContaining(["prepare", "linux", "desktop"]));
    const summarize = jobs.report?.steps?.find((step) => step.name === "Summarize");
    expect(summarize?.env).toMatchObject({
      RETEST: `\${{ needs.prepare.outputs.retest }}`,
      LINUX_PLANNED: `\${{ fromJSON(needs.prepare.outputs.linux).include[0] != null }}`,
      LINUX_RESULT: `\${{ needs.linux.result }}`,
      DESKTOP_PLANNED: `\${{ fromJSON(needs.prepare.outputs.desktop).include[0] != null }}`,
      DESKTOP_RESULT: `\${{ needs.desktop.result }}`,
      DESKTOP_COMMIT: `\${{ needs.prepare.outputs.desktop_commit }}`,
      DESKTOP_MISSING: `\${{ needs.prepare.outputs.desktop_missing }}`,
      DRIVER: `\${{ needs.prepare.outputs.driver }}`,
    });
  });

  const summarize = (env: Record<string, string>, reports?: unknown) => {
    const script = jobs.report?.steps?.find((step) => step.name === "Summarize")?.run ?? "";
    const dir = mkdtempSync(join(tmpdir(), "journeys-report-"));
    const summary = join(dir, "summary.md");
    writeFileSync(summary, "");
    if (reports) {
      const shard = join(dir, "reports", "journeys-linux-1-attempt-1");
      mkdirSync(shard, { recursive: true });
      writeFileSync(join(shard, "reports.json"), JSON.stringify(reports));
    }
    const result = spawnSync("bash", ["-c", script], {
      encoding: "utf8",
      env: {
        PATH: process.env.PATH ?? "",
        REPORT_DIR: dir,
        GITHUB_STEP_SUMMARY: summary,
        RETEST: "",
        GITHUB_SHA: "fixture",
        TARGET: "v14.11.0",
        TRIGGER: "release",
        DESKTOP_TARGET: "v14.11.0",
        DESKTOP_COMMIT: "",
        DESKTOP_MISSING: "",
        DRIVER: "",
        ...env,
      },
    });
    const text = readFileSync(summary, "utf8");
    rmSync(dir, { recursive: true, force: true });
    return { status: result.status, stdout: result.stdout, stderr: result.stderr, summary: text };
  };

  test("report passes with a notice when prepare planned no matrix at all", () => {
    const result = summarize({
      LINUX_PLANNED: "false",
      LINUX_RESULT: "skipped",
      DESKTOP_PLANNED: "false",
      DESKTOP_RESULT: "skipped",
    });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("::notice title=journeys-none-planned::");
    expect(result.summary).not.toContain("No shard wrote a report");
  });

  test("issue retest requires the selected case in the shard receipts", () => {
    const env = {
      RETEST: "1347:requested-case",
      LINUX_PLANNED: "false",
      LINUX_RESULT: "skipped",
      DESKTOP_PLANNED: "false",
      DESKTOP_RESULT: "skipped",
    };
    for (const reports of [undefined, [{ cases: [{ id: "sibling" }] }]]) {
      const result = summarize(env, reports);
      expect(result.status).toBe(1);
      expect(result.stdout).toContain("::error title=journeys-retest-missing::");
      expect(result.summary).toContain("requested-case");
    }
    const result = summarize({ ...env, LINUX_PLANNED: "true", LINUX_RESULT: "success" }, [
      { suite: "target", outcome: "passed", cases: [{ id: "requested-case", status: "passed" }] },
    ]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("::notice title=journeys-digest::");
  });

  test("bug #1601: issue retest fails when the requested journey did not pass", () => {
    const env = {
      RETEST: "1469:requested-case",
      LINUX_PLANNED: "true",
      LINUX_RESULT: "failure",
      DESKTOP_PLANNED: "false",
      DESKTOP_RESULT: "skipped",
    };
    for (const status of ["blocked", "inconclusive", "failed"]) {
      const result = summarize(env, [
        {
          suite: "connector-oauth",
          outcome: status === "failed" ? "regression" : "blocked",
          reason: "The suite exited 1 without a receipt",
          cases: [{ id: "requested-case", status }],
        },
      ]);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("::error title=journeys-retest-not-passed::");
      expect(result.stdout).toContain("::error title=journeys-summary-failed::");
      expect(result.summary).toContain(`Retest of requested-case (#1469) did not pass: ${status}`);
      expect(result.summary).toContain("The suite exited 1 without a receipt");
    }
  });

  test("a non-retest run with a blocked suite keeps its report-only exit", () => {
    const result = summarize(
      {
        LINUX_PLANNED: "true",
        LINUX_RESULT: "success",
        DESKTOP_PLANNED: "false",
        DESKTOP_RESULT: "skipped",
      },
      [
        {
          suite: "connector-oauth",
          outcome: "blocked",
          reason: "blocked",
          cases: [{ id: "requested-case", status: "blocked" }],
        },
      ],
    );
    expect(result.status).toBe(0);
    expect(result.stdout).not.toContain("journeys-retest-not-passed");
  });

  test("report fails and names the matrix when a planned linux matrix was skipped", () => {
    const result = summarize({
      LINUX_PLANNED: "true",
      LINUX_RESULT: "skipped",
      DESKTOP_PLANNED: "false",
      DESKTOP_RESULT: "skipped",
    });
    expect(result.status).toBe(1);
    expect(result.stdout).toContain(
      "::error title=journeys-not-run::prepare planned these matrices but they did not run: linux (skipped)",
    );
  });

  test("report fails when planned matrices ran but wrote no report", () => {
    const result = summarize({
      LINUX_PLANNED: "true",
      LINUX_RESULT: "failure",
      DESKTOP_PLANNED: "false",
      DESKTOP_RESULT: "skipped",
    });
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("::error title=journeys-no-report::");
  });
});

test("the Linux workbook journey uses the Python that imports openpyxl before the shard runs", () => {
  const steps = jobs.linux?.steps ?? [];
  const install = steps.findIndex((step) => step.run?.includes("python3-openpyxl"));
  const run = steps.findIndex((step) => step.run?.includes("bun qa/runner/cli.ts run "));
  expect(install).toBeGreaterThanOrEqual(0);
  expect(run).toBeGreaterThan(install);
  expect(steps[install]).toMatchObject({
    if: `\${{ contains(matrix.suites, 'cli-workbook-extract') }}`,
  });
  const commands = steps[install]?.run ?? "";
  expect(commands).toContain("/usr/bin/python3 -c 'from openpyxl import Workbook, load_workbook'");
  expect(commands).toContain('echo "QA_WORKBOOK_PYTHON=/usr/bin/python3" >> "$GITHUB_ENV"');
  const launcher = readFileSync(join(ROOT, "qa/cli/workbook-extract-managed.sh"), "utf8");
  expect(launcher).toContain(`"\${QA_WORKBOOK_PYTHON:-python3}" qa/cli/workbook-extract.py`);
});

test("the Desktop job runs and uploads journey evidence even when the install step fails", () => {
  const steps = jobs.desktop?.steps ?? [];
  const run = steps.find((step) => step.name === "Run Desktop journeys");
  expect(steps.some((step) => step.id === "resolve")).toBe(true);
  expect(run?.if).toContain("!cancelled()");
  expect(run?.if).toContain("steps.resolve.outcome == 'success'");

  const upload = steps.find((step) => step.with?.name?.startsWith("journeys-desktop-attempt-"));
  const paths = (upload?.with?.path ?? "").split("\n").map((line) => line.trim());
  const evidence = "$" + "{{ env.REPORT_DIR }}/run/desktop-nightly/evidence/";
  expect(upload?.if).toBe("always()");
  expect(paths).toContain(evidence);
  for (const excluded of ["**/*.dmg", "**/bundle.env", "**/profile/**", "**/console.raw"]) {
    expect(paths).toContain(`!${evidence}${excluded}`);
  }
});

test("bug #1611: the Desktop job installs the journey tools the sign-in driver imports before it runs the journeys", () => {
  const steps = jobs.desktop?.steps ?? [];
  const run = steps.findIndex((step) => step.name === "Run Desktop journeys");
  const install = steps.findIndex((step) => /npm ci\b.*--prefix qa\b/.test(step.run ?? ""));
  expect(install).toBeGreaterThan(-1);
  expect(install).toBeLessThan(run);
  const tools = steps[install];
  expect(tools?.if).toContain("!cancelled()");
  expect(tools?.if).toContain("steps.resolve.outcome == 'success'");
  expect(tools?.run).toContain(
    'echo "QA_PLAYWRIGHT_MODULE=$PWD/qa/node_modules/playwright/index.mjs" >> "$GITHUB_ENV"',
  );
});

test("bug #1788: the report job tracks suites without a verdict and keeps the state for the next run", () => {
  const report = jobs.report;
  const steps = report?.steps ?? [];
  const summarize = steps.findIndex((step) => step.name === "Summarize");
  const track = steps.findIndex((step) => step.run?.includes("cli.ts lost-verdicts"));
  const keep = steps.findIndex((step) => step.uses?.startsWith("actions/upload-artifact@"));
  expect(track).toBeGreaterThan(summarize);
  expect(keep).toBeGreaterThan(track);
  expect(report?.permissions).toEqual({ actions: "read", contents: "read", issues: "write" });
  expect(steps[track]?.if).toContain("!cancelled()");
  expect(steps[track]?.if).toContain("needs.prepare.outputs.only == ''");
  expect(steps[track]?.if).toContain("github.ref == 'refs/heads/main'");
  expect(steps[keep]?.if).toContain("!cancelled()");
  expect(steps[keep]?.with).toMatchObject({ name: "suite-verdicts", overwrite: true });
});

test("bug #1835: a run from another branch files no issue for a failed journey", () => {
  const runs = Object.values(jobs)
    .flatMap((job) => job?.steps ?? [])
    .filter((step) => step.run?.includes("cli.ts run "));
  expect(runs).toHaveLength(2);
  for (const step of runs)
    expect(step.env?.QA_PUBLISH).toContain(
      "(github.ref == 'refs/heads/main' || startsWith(github.ref, 'refs/tags/v')) && '1' || '0'",
    );
});
