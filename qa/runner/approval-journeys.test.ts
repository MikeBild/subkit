import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { detectUserIntent } from "../../apps/engine/src/conversations/intent-detector.ts";
import { receiptFromObservations } from "../cloud/airtable-receipt.mjs";
import { goals, missingGoals, stopped } from "../exploratory/recipes-linear/verdict.mjs";
import { assertReturningCohort } from "../intercom/cohort.mjs";
import { ProductDiscrepancy } from "../lib/recipe-approval.mjs";
import { allStepsDone } from "../twilio/fixture.mjs";

const root = join(import.meta.dir, "../..");
const folders: string[] = [];
const folder = async () => {
  const path = await mkdtemp(join(tmpdir(), "approval-journeys-"));
  folders.push(path);
  return path;
};
afterEach(async () => {
  for (const path of folders.splice(0)) await rm(path, { recursive: true, force: true });
});

interface ReceiptCase {
  id: string;
  status: string;
  steps: { status: string; actual: unknown }[];
}

describe("airtable-inventory receipt", () => {
  const sources = [
    "choose-exact-inventory-destination",
    "amend-quantity-preserve-sibling-fields",
    "find-filtered-inventory-across-pages",
    "remove-only-obsolete-item",
  ];
  const reads = ["list-bases", "list-tables", "get-record", "list-records-formula"];
  const writes = ["create-record", "update-record", "delete-record"];
  const observations = () => ({
    release: "v14.18.2",
    cases: sources.map((id, index) => ({
      id,
      expected: id,
      status: "passed_with_explicit_configuration",
      actual: { record: id },
      measurements: [
        ...(index === 0
          ? [
              ...reads.map((recipe) => ({
                variant: "shipped",
                recipe,
                execution_outcome: { kind: "succeeded" },
                requests: [{ status: 200 }],
              })),
              ...writes.map((recipe) => ({
                variant: "shipped",
                recipe,
                execution_outcome: { kind: "held" },
                requests: [],
              })),
            ]
          : []),
        { variant: "fixed-destination", recipe: "r", requests: [{ status: 200 }] },
      ],
    })),
    one_time_runs: writes.map((recipe) => ({
      recipe,
      status: "passed",
      decision_status: 200,
      execution_outcome: { kind: "succeeded" },
      requests: [{ status: 200 }],
      readback: { recipe },
    })),
  });
  const unchanged = (input: unknown) =>
    (receiptFromObservations(input).cases as ReceiptCase[]).find(
      (row) => row.id === "airtable-inventory-use-unchanged-published-recipes",
    );

  test("held unchanged writes pass only after an approved live run with readback", () => {
    expect(unchanged(observations())?.status).toBe("passed");
    const { one_time_runs: _, ...held } = observations();
    expect(unchanged(held)?.status).toBe("inconclusive");
    const unread = observations();
    (unread.one_time_runs[0] as { readback: unknown }).readback = null;
    expect(unchanged(unread)?.status).toBe("inconclusive");
  });

  test("an approved live run with a wrong result fails; an early stop stays undecided with its error", () => {
    const wrong = observations();
    Object.assign(wrong.one_time_runs[1] as object, { status: "failed", diagnostic: "Units is 1" });
    expect(unchanged(wrong)?.status).toBe("failed");
    expect(JSON.stringify(unchanged(wrong))).toContain("Units is 1");
    const stopped = observations();
    stopped.one_time_runs[1] = {
      recipe: "update-record",
      status: "inconclusive",
      diagnostic: "no approval card opened",
    } as never;
    expect(unchanged(stopped)?.status).toBe("inconclusive");
    expect(JSON.stringify(unchanged(stopped))).toContain("no approval card opened");
  });

  test("a measured discrepancy fails its case, a harness error does not", () => {
    const input = observations();
    Object.assign(input.cases[0] as object, {
      status: "failed",
      product_discrepancy: "two records",
      diagnostic: "two records",
    });
    Object.assign(input.cases[1] as object, {
      status: "needs_review",
      diagnostic: "approval button timeout",
    });
    const [first, second] = receiptFromObservations(input).cases as ReceiptCase[];
    expect(first?.status).toBe("failed");
    expect(second?.status).toBe("inconclusive");
    expect(second?.steps[1]?.actual).toBe("approval button timeout");
  });
});

test("a failed unchanged read names its error in the airtable receipt", () => {
  const source = (id: string, measurements: unknown[]) => ({
    id,
    expected: id,
    status: "needs_review",
    diagnostic: "stopped",
    measurements,
  });
  const { cases } = receiptFromObservations({
    release: "v14.18.2",
    cases: [
      source("choose-exact-inventory-destination", [
        {
          variant: "shipped",
          recipe: "list-tables",
          execution_outcome: { kind: "failed" },
          error: "execution_authority_changed",
          message: "Read request differs from its reviewed resource path",
          requests: [],
        },
      ]),
      source("amend-quantity-preserve-sibling-fields", []),
      source("find-filtered-inventory-across-pages", []),
      source("remove-only-obsolete-item", []),
    ],
  });
  const unchanged = (cases as ReceiptCase[]).at(-1);
  expect(unchanged?.status).toBe("failed");
  expect(unchanged?.steps[0]?.actual).toMatchObject({
    receipts: [
      {
        recipe: "list-tables",
        error: "execution_authority_changed",
        message: "Read request differs from its reviewed resource path",
      },
    ],
  });
});

test.each(["airtable", "exploratory/recipes-linear"])(
  "the %s chat request leaves the tool choice to the model",
  async (path) => {
    const source = await readFile(join(root, "qa", path, "journey.mjs"), "utf8");
    const prompts = [...source.matchAll(/prompt:\s*'([^']+)'/g)].map((match) => match[1] ?? "");
    expect(prompts.length).toBeGreaterThan(0);
    for (const prompt of prompts)
      expect(detectUserIntent(`${prompt} Reference run-1a2b3c4d`).forceTool).toBeUndefined();
  },
);

test("the twilio journey accepts only the run page text for completed steps", () => {
  for (const text of ["1 step · done", "Steps\n2 steps · all done\nDetails"])
    expect(text).toMatch(allStepsDone);
  for (const text of ["1 of 2 steps done", "1 of 2 steps failed", "Status\nqueued", "done", "Held"])
    expect(text).not.toMatch(allStepsDone);
});

describe("postgres-operations receipt", () => {
  const row = (id: string, kind: string, over: object = {}) => ({
    id,
    decisionStatus: 200,
    liveRun: { outcome: { kind: "succeeded" } },
    [kind]: { observed: 1 },
    businessStatus: "passed",
    visibleOutput: "rows",
    ...over,
  });
  const rows = () => [
    row("count-events-shipped", "count"),
    row("count-events-configured", "count"),
    row("count-empty_events-shipped", "count"),
    row("count-empty_events-configured", "count"),
    row("recent-shipped", "recent"),
    row("recent-configured", "recent"),
  ];
  const verdicts = (report: object) => {
    const run = Bun.spawnSync(
      [
        "python3",
        "-c",
        "import json,sys\nfrom remaining_receipts import observed\nprint(json.dumps(observed('postgres-operations', json.load(sys.stdin))))",
      ],
      { cwd: join(root, "qa/cloud"), stdin: Buffer.from(JSON.stringify(report)) },
    );
    expect(run.stderr.toString()).toBe("");
    return JSON.parse(run.stdout.toString()) as { status: string; observation: unknown }[];
  };

  test("correct approved runs pass", () => {
    expect(verdicts({ directControls: rows() }).map((item) => item.status)).toEqual([
      "passed",
      "passed",
    ]);
  });

  test("one wrong shipped recipe fails when its own control passes", () => {
    const input = rows();
    input[2] = row("count-empty_events-shipped", "count", { businessStatus: "failed" });
    input[4] = row("recent-shipped", "recent", {
      liveRun: { outcome: { kind: "failed" } },
      recent: {},
      businessStatus: "failed",
    });
    expect(verdicts({ directControls: input }).map((item) => item.status)).toEqual([
      "failed",
      "failed",
    ]);
  });

  test("a missing approval or a failing control stays undecided", () => {
    const input = rows();
    input[0] = {
      id: "count-events-shipped",
      error: "wf_x was not offered",
      businessStatus: "failed",
    } as never;
    input[4] = row("recent-shipped", "recent", { businessStatus: "failed" });
    input[5] = row("recent-configured", "recent", { businessStatus: "failed" });
    const result = verdicts({ directControls: input });
    expect(result.map((item) => item.status)).toEqual(["inconclusive", "inconclusive"]);
    expect(JSON.stringify(result)).toContain("wf_x was not offered");
  });

  test("a correct result that Cockpit did not show is not a pass", () => {
    const input = rows();
    input[4] = row("recent-shipped", "recent", {
      visibleOutput: undefined,
      error: "sheet timeout",
    });
    expect(verdicts({ directControls: input })[1]?.status).toBe("inconclusive");
  });

  test("a journey that never reached the operations names its error", () => {
    expect(JSON.stringify(verdicts({ fixtureError: "POST /v1/connectors 500" }))).toContain(
      "POST /v1/connectors 500",
    );
  });
});

test("twilio receipt keeps the step error of an early stop", async () => {
  const dir = await folder();
  const output = join(dir, "output");
  await mkdir(join(dir, "qa/twilio"), { recursive: true });
  await mkdir(output);
  await writeFile(
    join(dir, "qa/twilio/managed.sh"),
    await readFile(join(root, "qa/twilio/managed.sh")),
  );
  await writeFile(join(dir, "qa/twilio/run.sh"), "exit 1\n");
  await writeFile(
    join(output, "observations.json"),
    JSON.stringify({
      release: "v1.2.3",
      cases: ["a", "b", "c"].map((id) => ({
        id,
        expected: id,
        measurements: [],
        status: "needs_review",
        diagnostic: "approval button timeout",
      })),
    }),
  );
  const run = Bun.spawnSync(["bash", "qa/twilio/managed.sh", output], {
    cwd: dir,
    env: { ...process.env, QA_RELEASE_TAG: "v1.2.3" },
  });
  expect(run.exitCode).toBe(1);
  const receipt = JSON.parse(await readFile(join(output, "spec-results.json"), "utf8"));
  expect(receipt.cases[0].status).toBe("inconclusive");
  expect(receipt.cases[0].steps[0].actual.diagnostic).toBe("approval button timeout");
});

describe("intercom returning cohort", () => {
  const cohort = { data: [{ id: "a" }, { id: "b" }], total_count: 2 };
  const sweep = (prior_total: number | null, new_since_last_sweep: number | null) => ({
    provider_status: [200],
    contact_ids: ["a", "b"],
    summary: { output_preview: { due_count: 2, prior_total, new_since_last_sweep } },
  });
  const observed = () => ({
    recipe_runs: [sweep(null, null), sweep(2, 0)],
    states: [
      { present: true, value: 2 },
      { present: true, value: 2 },
    ],
    message_requests: [] as unknown[],
  });

  test("accepts a stored total that the second run reads back", () => {
    expect(() => assertReturningCohort(observed(), cohort)).not.toThrow();
  });

  test.each([
    ["a null stored total", { states: [{ present: true, value: null }] }],
    [
      "a second run that forgets the first",
      { recipe_runs: [sweep(null, null), sweep(null, null)] },
    ],
    ["a sent message", { message_requests: [{}] }],
  ])("rejects %s", (_name, change) => {
    expect(() => assertReturningCohort({ ...observed(), ...change }, cohort)).toThrow();
  });
});

test("a setup crash leaves every case undecided with its error", async () => {
  const dir = await folder();
  await writeFile(
    join(dir, "crash.mjs"),
    `import {onEarlyStop} from ${JSON.stringify(join(root, "qa/lib/recipe-approval.mjs"))};
import {writeFileSync} from 'node:fs';
onEarlyStop({one:'first',two:'second'}, error => error.message, rows => writeFileSync('rows.json', JSON.stringify(rows)));
await Promise.reject(new Error('login timed out'));
`,
  );
  const run = Bun.spawnSync(["node", "crash.mjs"], { cwd: dir });
  expect(run.exitCode).toBe(1);
  const rows = JSON.parse(await readFile(join(dir, "rows.json"), "utf8"));
  expect(rows.map((row: { id: string; status: string }) => [row.id, row.status])).toEqual([
    ["one", "needs_review"],
    ["two", "needs_review"],
  ]);
  expect(rows[0].diagnostic).toContain("login timed out");
});

describe("linear-recipes receipt", () => {
  const plan = "plan-selected-team-cycle-and-open-queue";
  const move = "move-linear-issue-through-team-states";
  const verdicts = async (cases: object[]) => {
    const dir = await folder();
    const release = "v1.2.3";
    await writeFile(join(dir, "release.json"), JSON.stringify({ tag: release }));
    await writeFile(join(dir, "result.json"), JSON.stringify({ release, cases }));
    const run = Bun.spawnSync(
      ["python3", "qa/cloud/first_party.py", "linear-recipes", dir, release],
      { cwd: root },
    );
    expect(run.stderr.toString()).toBe("");
    return (JSON.parse(run.stdout.toString()).cases as ReceiptCase[]).sort((a, b) =>
      a.id.localeCompare(b.id),
    );
  };

  test("approved state changes pass, a wrong result fails, an early stop stays undecided", async () => {
    const passed = { id: plan, status: "passed" };
    const moved = async (row: object) => (await verdicts([passed, { id: move, ...row }]))[0];
    expect((await moved({ status: "passed" }))?.status).toBe("passed");
    const wrong = await moved(
      stopped(new ProductDiscrepancy("the approved run ended failed: prepared_request_changed")),
    );
    expect(wrong?.status).toBe("failed");
    expect(JSON.stringify(wrong)).toContain("prepared_request_changed");
    const early = await moved(stopped(new Error("the update stopped at model-setup: refused")));
    expect(early?.status).toBe("inconclusive");
    expect(JSON.stringify(early)).toContain("model-setup: refused");
  });

  test("a setup error is recorded once for every goal that has no result", async () => {
    expect(Object.keys(goals).sort()).toEqual([move, plan]);
    const done = { id: plan, status: "passed" };
    const rows = [done, ...missingGoals([done], new Error("login timed out"))];
    const result = await verdicts(rows);
    expect(result.map((row) => row.status)).toEqual(["inconclusive", "passed"]);
    expect(JSON.stringify(result[0])).toContain("setup: login timed out");
  });

  test("the launcher names the engine container and its host address before the journey", async () => {
    const script = await readFile(join(root, "qa/exploratory/recipes-linear/run.sh"), "utf8");
    const journey = script.indexOf('node "$root/journey.mjs"');
    for (const name of ["QA_ENGINE_CONTAINER", "QA_DOCKER_HOST_GATEWAY"]) {
      expect(script.indexOf(`export ${name}`)).toBeGreaterThan(0);
      expect(script.indexOf(`export ${name}`)).toBeLessThan(journey);
    }
  });
});
