import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { executeSuite } from "../../qa/runner/adapters/suite.ts";
import { parseCatalog } from "../../qa/runner/core/catalog.ts";
import { assessSuite, observedText } from "../../qa/runner/core/outcome.ts";
import { validateSubject } from "../../qa/runner/core/subject.ts";

const root = join(import.meta.dir, "../..");
const catalog = parseCatalog(await Bun.file(join(root, "qa/journeys/catalog.json")).json());
const suite = catalog.suites["desktop-nightly"]!;

const DRIVER_COMPILE_SECONDS = 300;
const SIGNIN_FIXTURE_START_SECONDS = 480;
const SUITE_STOP_GRACE_MINUTES = 2;
const INSTALL_AND_UPLOAD_MINUTES = 25;
const GITHUB_HOSTED_JOB_LIMIT_MINUTES = 360;

test("bug #1796: the Desktop budget covers the time limit of every journey it selects", () => {
  const listed = Bun.spawnSync(["python3", "qa/desktop/nightly/run.py", "--list"], { cwd: root });
  expect(listed.exitCode).toBe(0);
  const plan = JSON.parse(listed.stdout.toString()) as { ids: string[]; estimated_seconds: number };
  expect(suite.cases.filter((id) => !plan.ids.includes(id))).toEqual([]);
  expect(suite.budgetMinutes * 60).toBeGreaterThanOrEqual(
    plan.estimated_seconds + DRIVER_COMPILE_SECONDS + SIGNIN_FIXTURE_START_SECONDS,
  );
});

test("bug #1796: the Desktop job outlasts the budget and still has time to upload the evidence", async () => {
  const workflow = Bun.YAML.parse(
    await Bun.file(join(root, ".github/workflows/journeys.yml")).text(),
  ) as { jobs: { desktop: { "timeout-minutes": number } } };
  const minutes = workflow.jobs.desktop["timeout-minutes"];
  expect(minutes).toBeGreaterThanOrEqual(
    suite.budgetMinutes + SUITE_STOP_GRACE_MINUTES + INSTALL_AND_UPLOAD_MINUTES,
  );
  expect(minutes).toBeLessThanOrEqual(GITHUB_HOSTED_JOB_LIMIT_MINUTES);
});

test("bug #1796: a run whose budget ends early gives every selected journey one result with the reason", () => {
  const result = Bun.spawnSync(
    ["python3", "-m", "unittest", "qa/desktop/nightly/budget_end_test.py"],
    { cwd: root, stdout: "pipe", stderr: "pipe" },
  );
  expect(result.stderr.toString()).toContain("OK");
  expect(result.exitCode).toBe(0);
});

test("a journey blocked by the run budget is reported as not decided with its reason", async () => {
  const [passed, unstarted] = suite.cases as [string, string];
  const reason = "run budget used up: 20 s of 600 s left, a journey needs at least 30 s to start";
  const receipts = [
    { id: passed, status: "passed", reason: "ok" },
    { id: unstarted, status: "blocked", source: "run_budget", reason },
  ];
  const workDir = await mkdtemp(join(tmpdir(), "desktop-budget-"));
  try {
    const selected = {
      ...suite,
      cases: [passed, unstarted],
      command: [
        "python3",
        "-c",
        `
import json, os
from pathlib import Path
root = Path(os.environ['QA_EVIDENCE'])
for row in json.loads(${JSON.stringify(JSON.stringify(receipts))}):
    case = root / 'nightly' / row['id']
    case.mkdir(parents=True)
    (case / 'result.json').write_text(json.dumps(row))
(root / 'teardown.json').write_text('{"compose_down_exit": 0, "remaining_project_resources": 0}')
`,
      ],
    };
    const execution = await executeSuite("desktop-nightly", selected, {
      journeys: catalog.journeys,
      root,
      workDir,
      subject: validateSubject({
        kind: "release",
        tag: "v14.21.0",
        version: "14.21.0",
        commit: "a".repeat(40),
        engineImage: "example.invalid/subkit:14.21.0",
        artifactSha256: "b".repeat(64),
        assetDigests: { "subkit-desktop-mac-arm64.dmg": "b".repeat(64) },
      }),
      subjectEnv: {},
      ports: [18001, 18002, 18003],
    });
    const result = assessSuite(selected, execution.run);
    expect(result.outcome).toBe("blocked");
    expect(result.cases.map((row) => row.id).sort()).toEqual([passed, unstarted].sort());
    expect(result.cases.find((row) => row.id === unstarted)).toMatchObject({
      status: "blocked",
      actual: reason,
    });
    expect(observedText(result)).toContain(`blocked: ${unstarted} — ${reason}`);
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
});
