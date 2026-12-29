import { expect, test } from "bun:test";
import {
  bucketDate,
  exercise,
  expected,
  ids,
  innerWindow,
  judge,
  localDate,
  tally,
  zoneFor,
} from "../cli/qa14506/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const journey = (id) => catalog.journeys.find((row) => row.id === id);
const suiteName = "launcher-qa14506-cli";

for (const [index, id] of ids.entries()) {
  test(`AC-${index + 1}/AC-5: ${id} is automated in the launcher suite that --only selects`, () => {
    expect(journey(id)?.status).toBe("automated");
    expect(journey(id).suite).toBe(suiteName);
    expect(journey(id).criteria).toEqual([expected[index]]);
    expect(journey(id).source.path).toBe("qa/cli/qa14506/cases.mjs");
    expect(selectedCases(catalog, suiteName, { kind: "main" }, [id])).toEqual([id]);
  });

  test(`Rules: ${id} journey text is English`, () => {
    expect(germanTextLines(JSON.stringify(journey(id), null, 1))).toEqual([]);
  });
}

test("Rules: the suite is a main launcher with a cleanup receipt and lists every case", () => {
  const suite = catalog.suites[suiteName];
  expect(suite.kind).toBe("launcher");
  expect(suite.command).toEqual(["bash", "qa/cli/qa14506/local.sh"]);
  expect(suite.cases).toEqual(ids);
  expect(suite.subjects).toContain("main");
  expect(suite.cleanupReceipt).toBe(true);
});

// ---- Pure helpers ----

test("AC-4: the zone differs from UTC at any hour of the run", () => {
  expect(zoneFor("2026-12-29T00:09:11.018Z")).toBe("Pacific/Honolulu");
  expect(zoneFor("2026-12-29T09:59:59.000Z")).toBe("Pacific/Honolulu");
  expect(zoneFor("2026-12-29T10:00:00.000Z")).toBe("Pacific/Kiritimati");
  expect(zoneFor("2026-12-29T23:59:59.000Z")).toBe("Pacific/Kiritimati");
  for (let hour = 0; hour < 24; hour++) {
    const at = `2026-11-26T${String(hour).padStart(2, "0")}:30:00.000Z`;
    expect(localDate(at, zoneFor(at))).not.toBe(localDate(at, "UTC"));
  }
});

test("AC-4: a daily bucket is labelled by the date its ts names", () => {
  expect(bucketDate("2026-11-25T00:00:00.000Z")).toBe("2026-11-25");
  expect(bucketDate("2026-11-25T00:00:00-10:00")).toBe("2026-11-25");
});

test("AC-3: the inner window lies between the first and second runs and between the second and third", () => {
  const reads = [
    { started_at: "2026-12-29T00:00:00.000Z", finished_at: "2026-12-29T00:00:01.000Z" },
    { started_at: "2026-12-29T00:00:03.000Z", finished_at: "2026-12-29T00:00:04.000Z" },
    { started_at: "2026-12-29T00:00:06.000Z", finished_at: null },
  ];
  expect(innerWindow(reads)).toEqual({ from: "2026-12-29T00:00:02.000Z", to: "2026-12-29T00:00:05.000Z" });
});

test("AC-2: tally counts each launch channel once per run", () => {
  expect(tally(["api", "cli", "cli"])).toEqual({ api: 1, cli: 2 });
});

// ---- In-memory Engine and CLI behind the ports ----

const RUN_MS = 40;

function world(faults = {}, start = "2026-12-29T00:09:00.000Z") {
  let clock = Date.parse(start);
  let sequence = 0;
  const uuid = () => `00000000-0000-4000-8000-${String(++sequence).padStart(12, "0")}`;
  const workflows = new Map();
  const executions = [];
  const claimed = [];
  const approvals = [];
  const keyed = new Map();
  const view = (row) => ({
    id: row.id,
    workflow_id: row.workflow_id,
    status: row.status,
    request_source: faults.apiRecordedAsCli ? "cli" : row.request_source,
    started_at: new Date(row.started).toISOString(),
    finished_at: new Date(row.started + RUN_MS).toISOString(),
  });
  // Starts a run; an idempotency key seen before replays the first run.
  const launch = (workflowId, request_source, key, scope) => {
    const known = key && !(faults.cliKeyStartsNewRun && scope === "cli") ? keyed.get(key) : null;
    if (known) {
      if (faults.replayAddsHistory) executions.push({ ...known, id: uuid() });
      return { row: known, replay: !faults.replayFlagMissing };
    }
    clock += 5;
    const row = { id: uuid(), workflow_id: workflowId, request_source, status: "succeeded", started: clock };
    clock += RUN_MS;
    executions.push(row);
    if (key) keyed.set(key, row);
    return { row, replay: false };
  };
  const stats = (query) => {
    const from = Date.parse(query.get("from"));
    const to = Date.parse(query.get("to"));
    const tz = query.get("tz") ?? "UTC";
    const rows = executions.filter(
      (row) =>
        row.workflow_id === query.get("workflow_id") &&
        (faults.statsIgnoresWindow || (row.started >= from && row.started < to)),
    );
    const counted = faults.statsDoublesCli ? rows.flatMap((row) => (row.request_source === "cli" ? [row, row] : [row])) : rows;
    const source = (row) => (faults.apiRecordedAsCli ? "cli" : row.request_source);
    const keys = query.get("group_by") === "request_source" ? [...new Set(counted.map(source))] : [null];
    const date = (row) => localDate(row.started, faults.statsIgnoresTz ? "UTC" : tz);
    const groups = keys.map((key) => {
      const members = counted.filter((row) => key === null || source(row) === key);
      const days = [...new Set(members.map(date))];
      return {
        key: key === null ? {} : { request_source: key },
        buckets: days.map((day) => ({ ts: `${day}T00:00:00.000Z`, executions: members.filter((row) => date(row) === day).length })),
        totals: { executions: members.length },
      };
    });
    return {
      status: 200,
      body: {
        tz: faults.statsDropsTz ? "UTC" : tz,
        groups,
        totals: { executions: { count: counted.length, by_status: tally(counted.map((row) => row.status)) } },
      },
    };
  };
  const probe = async (path, { as, method = "GET", body, headers = {} } = {}) => {
    const [base, search] = path.split("?");
    const query = new URLSearchParams(search);
    if (method === "POST" && base === "/v1/executions") {
      expect(as).toBe("owner");
      const { row, replay } = launch(body.workflow_id, "api", headers["idempotency-key"], "http");
      return body.async
        ? { status: 202, body: { execution_id: row.id, status: "queued", ...(replay ? { idempotent_replay: true } : {}) } }
        : { status: 200, body: { execution_id: row.id, status: row.status } };
    }
    expect(as).toBe("reader");
    if (base === "/v1/executions")
      return { status: 200, body: { items: executions.filter((row) => row.workflow_id === query.get("workflow_id")).map(view) } };
    const execution = base.match(/^\/v1\/executions\/(.+)$/);
    if (execution) {
      const row = executions.find((candidate) => candidate.id === execution[1]);
      return row ? { status: 200, body: view(row) } : { status: 404, body: { code: "not_found" } };
    }
    if (base === "/v1/stats/executions") return faults.statsForbidden ? { status: 403, body: { code: "forbidden" } } : stats(query);
    throw new Error(`unexpected probe ${method} ${path}`);
  };
  const request = async (path, { method = "GET", body } = {}) => {
    if (method === "POST" && path === "/v1/workflows") {
      const workflow = { id: uuid(), current_version_id: uuid(), name: body.name, slug: body.slug };
      workflows.set(workflow.id, workflow);
      return workflow;
    }
    if (path.includes("/authority-preview")) return { digest: "sha256:manifest", suggested_bounds: { valid_from: "a", valid_until: "b" } };
    throw new Error(`unexpected HTTP ${method} ${path}`);
  };
  const run = (stdout, exit = 0, stderr = "") => ({ exit, stdout, stderr, calls: [] });
  const cli = async (args, { as = "owner" } = {}) => {
    const [group, verb, target] = args;
    if (group === "workflows" && verb === "run") {
      expect(as).toBe("owner");
      const at = args.indexOf("--idempotency-key");
      const { row, replay } = launch(target, "cli", at > 0 ? args[at + 1] : null, "cli");
      return run(JSON.stringify(replay ? { execution_id: row.id, status: row.status, idempotent_replay: true } : { execution_id: row.id, status: row.status, environment: "dev" }));
    }
    expect(as).toBe("reader");
    if (group === "executions" && verb === "get") {
      if (faults.cliGetFails) return run("", 1, "error: not found");
      const row = executions.find((candidate) => candidate.id === target);
      return run(JSON.stringify(view(row)));
    }
    if (group === "executions" && verb === "list") return run(JSON.stringify(executions.map(view)));
    throw new Error(`unexpected CLI ${args.join(" ")}`);
  };
  const ports = {
    cli,
    request,
    probe,
    session: async (path, { body }) => {
      approvals.push(body.max_runs);
      return { id: "authority" };
    },
    principals: { owner: "owner", ownerKey: "key", reader: "reader" },
    now: () => new Date(clock).toISOString(),
    wait: async (ms) => {
      clock += ms;
    },
    execution: (executionId) => claimed.push(executionId),
  };
  return { ports, claimed, approvals, executions };
}

const verdict = async (index, faults, start) => judge(index, await exercise(index, world(faults, start).ports));

// ---- 1. Idempotent replay across HTTP and CLI ----

test("AC-1: the CLI replaying an HTTP key answers the original run and only one run exists", async () => {
  const state = world();
  const result = judge(0, await exercise(0, state.ports));
  expect(result.status, result.actual).toBe("passed");
  expect(state.executions).toHaveLength(1);
  expect(state.claimed).toEqual([state.executions[0].id]);
  expect(state.approvals).toEqual([2]);
  expect(result.observation.replay).toMatchObject({ id: state.executions[0].id, replay: true });
});

test("AC-1: a CLI that starts a second run under the HTTP key fails", async () => {
  const result = await verdict(0, { cliKeyStartsNewRun: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("the CLI replay answered execution");
  expect(result.actual).toContain("idempotent_replay null instead of true");
  expect(result.actual).toContain("instead of only the original run");
});

test("AC-1: a replay without the replay flag fails", async () => {
  const result = await verdict(0, { replayFlagMissing: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toBe("the CLI replay answered idempotent_replay null instead of true");
});

test("AC-1: a replay that adds a run to the history fails in both readers", async () => {
  const result = await verdict(0, { replayAddsHistory: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("the workflow's history holds");
  expect(result.actual).toContain("the reader's executions list shows");
});

test("AC-1: a reader CLI that cannot reopen the run fails", async () => {
  const result = await verdict(0, { cliGetFails: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("executions get");
});

test("AC-1: an HTTP start that is refused fails without a CLI replay", () => {
  const result = judge(0, { workflow: { id: "wf" }, key: "k", original: { status: 403, id: null, replay: null, code: "forbidden" } });
  expect(result.status).toBe("failed");
  expect(result.actual).toBe("the direct HTTP start with an Idempotency-Key answered HTTP 403 forbidden without a queued run");
});

// ---- 2. Statistics by launch channel ----

test("AC-2: one API and two CLI runs counted once per channel reconcile with the reopened runs", async () => {
  const state = world();
  const result = judge(1, await exercise(1, state.ports));
  expect(result.status, result.actual).toBe("passed");
  expect(state.executions.map((row) => row.request_source)).toEqual(["api", "cli", "cli"]);
  expect(state.claimed).toEqual(state.executions.map((row) => row.id));
  expect(result.observation.stats.groups).toEqual([
    { request_source: "api", executions: 1 },
    { request_source: "cli", executions: 2 },
  ]);
});

test("AC-2: statistics that count a CLI run twice fail", async () => {
  const result = await verdict(1, { statsDoublesCli: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain('the statistics count {"api":1,"cli":4} per launch channel instead of {"api":1,"cli":2}');
  expect(result.actual).toContain("the statistics total 5 runs instead of 3");
  expect(result.actual).toContain("do not reconcile with the reopened runs");
});

test("AC-2: an API run recorded under the CLI channel fails", async () => {
  const result = await verdict(1, { apiRecordedAsCli: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain('records launch channel "cli" instead of api');
  expect(result.actual).toContain('the statistics count {"cli":3}');
});

test("AC-2: statistics the reader may not read fail", async () => {
  const result = await verdict(1, { statsForbidden: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toBe("the reader requested the statistics grouped by request_source as HTTP 403");
});

// ---- 3. Statistics window ----

test("AC-3: the broad window counts three runs and the inner window only the second", async () => {
  const state = world();
  const result = judge(2, await exercise(2, state.ports));
  expect(result.status, result.actual).toBe("passed");
  expect(result.observation.broad).toEqual({ status: 200, count: 3, by_status: { succeeded: 3 } });
  expect(result.observation.narrow).toEqual({ status: 200, count: 1, by_status: { succeeded: 1 } });
  expect(state.claimed).toHaveLength(3);
});

test("AC-3: statistics that ignore the window edges fail", async () => {
  const result = await verdict(2, { statsIgnoresWindow: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toMatch(/the window .* counts 3 runs instead of only the second run/);
});

test("AC-3: a reader CLI that cannot read the runs fails before any window is asked", async () => {
  const result = await verdict(2, { cliGetFails: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toMatch(/executions get .* exited 1 without a start time/);
  expect(result.observation.narrow).toBeUndefined();
});

// ---- 4. Local calendar date ----

test("AC-4: before 10:00 UTC the Honolulu report places the run under the previous local date", async () => {
  const result = await verdict(3, {}, "2026-11-26T00:09:00.000Z");
  expect(result.status, result.actual).toBe("passed");
  expect(result.observation.zone).toBe("Pacific/Honolulu");
  expect(result.observation.expectedDates).toEqual({ UTC: "2026-11-26", "Pacific/Honolulu": "2026-11-25" });
});

test("AC-4: from 10:00 UTC the Kiritimati report places the run under the next local date", async () => {
  const result = await verdict(3, {}, "2026-11-26T15:00:00.000Z");
  expect(result.status, result.actual).toBe("passed");
  expect(result.observation.zone).toBe("Pacific/Kiritimati");
  expect(result.observation.expectedDates).toEqual({ UTC: "2026-11-26", "Pacific/Kiritimati": "2026-11-27" });
});

test("AC-4: a daily report that ignores the requested zone fails", async () => {
  const result = await verdict(3, { statsIgnoresTz: true }, "2026-11-26T00:09:00.000Z");
  expect(result.status).toBe("failed");
  expect(result.actual).toContain('the daily report in Pacific/Honolulu places the run under [["2026-11-26",1]] instead of [["2026-11-25",1]]');
});

test("AC-4: a daily report that answers another zone than requested fails", async () => {
  const result = await verdict(3, { statsDropsTz: true }, "2026-11-26T00:09:00.000Z");
  expect(result.status).toBe("failed");
  expect(result.actual).toContain('the daily report requested in Pacific/Honolulu answers tz "UTC"');
});

test("AC-4: a daily report that changes the count fails", async () => {
  const result = await verdict(3, {}, "2026-11-26T00:09:00.000Z");
  expect(result.status, result.actual).toBe("passed");
  const doubled = judge(3, {
    ...result.observation,
    local: { ...result.observation.local, count: 2, buckets: [{ ts: "2026-11-25T00:00:00.000Z", executions: 2 }] },
  });
  expect(doubled.status).toBe("failed");
  expect(doubled.actual).toContain("the daily report in Pacific/Honolulu counts 2 runs instead of 1");
});
