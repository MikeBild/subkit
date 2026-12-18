import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = join(import.meta.dir, "../..");
type Step = { name?: string; run?: string; with?: { name?: string; "if-no-files-found"?: string } };
const { jobs } = Bun.YAML.parse(
  readFileSync(join(root, ".github/workflows/journeys.yml"), "utf8"),
) as { jobs: Record<string, { steps: Step[] }> };
test("journey uploads are unique per attempt on both platforms", () => {
  for (const [job, name] of [
    ["linux", `journeys-linux-\${{ matrix.shard }}`],
    ["desktop", "journeys-desktop"],
  ] as const) {
    expect(
      jobs[job]?.steps.some((s) => s.with?.name === `${name}-attempt-\${{ github.run_attempt }}`),
    ).toBe(true);
  }
});

const run = (artifacts: Record<string, string | null>, retest = "", linux = "success") => {
  const dir = mkdtempSync(join(tmpdir(), "journey-tries-"));
  try {
    for (const [name, id] of Object.entries(artifacts)) {
      const path = join(dir, "reports", `journeys-${name}`);
      mkdirSync(path, { recursive: true });
      if (id)
        writeFileSync(
          join(path, "reports.json"),
          JSON.stringify([
            {
              suite: id.split(":")[0],
              outcome: id.endsWith(":old") || id.endsWith(":closed") ? "blocked" : "passed",
              ...(id.endsWith(":closed") ? { error: "private diagnostic" } : {}),
              cases: [{ id, status: id.endsWith(":old") ? "blocked" : "passed" }],
            },
          ]),
        );
    }
    const script = jobs.report?.steps.find((s) => s.name === "Summarize")?.run;
    if (!script) throw Error("No summary");
    const result = spawnSync("bash", ["-c", script], {
      cwd: root,
      encoding: "utf8",
      env: {
        PATH: process.env.PATH,
        REPORT_DIR: dir,
        GITHUB_STEP_SUMMARY: join(dir, "summary.md"),
        GITHUB_SHA: "fixture",
        TARGET: "v14.12.1",
        TRIGGER: "manual",
        DESKTOP_TARGET: "v14.12.1",
        // The step's env block always sets these; GitHub passes "" for an absent prepare output.
        DESKTOP_COMMIT: "",
        DESKTOP_MISSING: "",
        DRIVER: "",
        RETEST: retest,
        LINUX_PLANNED: "true",
        LINUX_RESULT: linux,
        DESKTOP_PLANNED: "true",
        DESKTOP_RESULT: "success",
        GITHUB_RUN_ATTEMPT: "10",
      },
    });
    return { code: result.status, output: result.stdout + result.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};
const reports = {
  "linux-1-attempt-2": "a:old",
  "linux-1-attempt-10": "a:new",
  "linux-2-attempt-1": "b",
  "desktop-attempt-1": "c:old",
  "desktop-attempt-3": "c:new",
};
test("summary uses the last numeric attempt per shard and keeps untouched siblings", () => {
  const result = run(reports, "1:a:new");
  expect(result.code).toBe(0);
  expect(result.output).toContain('"journeysPassed":3');
  expect(result.output).toContain('"journeys":3');
  expect(run(reports, "1:a:old").code).toBe(1);
});
test("an incomplete retry cannot inherit an earlier pass", () => {
  expect(run({ ...reports, "linux-2-attempt-10": null }).code).toBe(1);
  expect(run(reports, "", "failure").code).toBe(1);
});
test("a retry without any upload cannot silently reuse the previous artifact", () => {
  for (const job of ["linux", "desktop"]) {
    const upload = jobs[job]?.steps.find((s) => s.with?.name?.startsWith("journeys-"));
    expect(upload?.with?.["if-no-files-found"]).toBe("error");
  }
  const result = run({ "linux-1-attempt-1": "passed-before" }, "", "failure");
  expect(result.code).toBe(1);
  expect(result.output).toContain("journeys-retry-failed");
  expect(result.output).not.toContain("journeys-digest");
});
test("receipt failure counts raw results once and remains an error", () => {
  const result = run({ "linux-1-attempt-1": "a", "linux-1-attempt-10": "a:closed" });
  expect(result.code).toBe(1);
  expect(result.output).toContain("::error title=journeys-summary-failed::");
  expect(result.output).toContain("Blocked suites: 1");
  expect(result.output).toContain("Raw cases passed: 1/1");
  expect(result.output).not.toContain("private diagnostic");
  expect(result.output).not.toContain("::notice title=journeys-digest::");
});
