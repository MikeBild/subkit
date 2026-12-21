import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { berlinCutoff, berlinWallClock, consumeBerlinCutoff } from "../business-data/berlin-cutoff.mjs";
import { exercise, expected, ids as auditIds, judge, selectedTypes } from "../http-audit/qa14483/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const berlin = "berlin-booking-cutoff";
const [mixed, queue] = auditIds;
const ids = [mixed, queue, berlin];
const journey = (id) => catalog.journeys.find((row) => row.id === id);
const auditSuite = "launcher-qa14483-http-audit";
const berlinSuite = "business-data-berlin-booking-cutoff";

for (const [index, id] of ids.entries()) {
  test(`AC-${index + 1}/AC-4: ${id} is automated in a catalog suite that --only selects`, () => {
    expect(journey(id)?.status).toBe("automated");
    const suite = catalog.suites[journey(id).suite];
    expect(suite.cases).toContain(id);
    expect(suite.subjects).toContain("main");
    expect(selectedCases(catalog, journey(id).suite, { kind: "main" }, [id])).toEqual([id]);
  });

  test(`Rules: ${id} journey text is English`, () => {
    expect(germanTextLines(JSON.stringify(journey(id), null, 1))).toEqual([]);
  });
}

test("AC-1/AC-2: both audit journeys share one launcher suite and keep their criteria", () => {
  const suite = catalog.suites[auditSuite];
  expect(suite.kind).toBe("launcher");
  expect(suite.command).toEqual(["bash", "qa/http-audit/qa14483/local.sh"]);
  expect(suite.cases).toEqual(auditIds);
  expect(suite.cleanupReceipt).toBe(true);
  for (const [index, id] of auditIds.entries()) {
    expect(journey(id).suite).toBe(auditSuite);
    expect(journey(id).criteria).toEqual([expected[index]]);
    expect(journey(id).expected).toBe(expected[index]);
  }
});

test("AC-3: the Berlin suite runs only its journey through the business-data wrapper", () => {
  const suite = catalog.suites[berlinSuite];
  expect(journey(berlin).suite).toBe(berlinSuite);
  expect(suite.kind).toBe("receipt");
  expect(suite.cases).toEqual([berlin]);
  expect(suite.command).toEqual(["bash", "qa/business-data/decisions.sh", berlin]);
  expect(suite.requiredFiles).toContain("spec-results.json");
  expect(journey(berlin).criteria).toEqual([
    "The earlier 02:30 (Europe/Berlin) on 27 October 2024 corresponds to 00:30 UTC.",
  ]);
});

// ---- Berlin booking cutoff: the independent consumer ----

test("AC-3: the criterion is the earlier 02:30 Berlin on 27 October 2024, 00:30 UTC", () => {
  expect(berlinCutoff).toEqual({ wall: "2024-10-27T02:30:00", zone: "Europe/Berlin", instant: "2024-10-27T00:30:00Z" });
  // The clocks go back from 03:00 CEST to 02:00 CET: 02:30 happens at +02:00 and again at +01:00.
  expect(berlinWallClock("2024-10-27T00:30:00Z")).toEqual({ local: "2024-10-27T02:30:00", offset: "+02:00" });
  expect(berlinWallClock("2024-10-27T01:30:00Z")).toEqual({ local: "2024-10-27T02:30:00", offset: "+01:00" });
});

test("AC-3: the consumer accepts the persisted earlier instance", () => {
  const seen = consumeBerlinCutoff({ result_markdown: "2024-10-27T00:30:00Z", step_output: { result_markdown: "2024-10-27T00:30:00Z" } });
  expect(seen).toMatchObject({ instant: "2024-10-27T00:30:00Z", local: "2024-10-27T02:30:00", offset: "+02:00", occurrence: "earlier" });
});

test("AC-3: the consumer refuses the later instance of 02:30", () => {
  expect(() => consumeBerlinCutoff({ result_markdown: "2024-10-27T01:30:00Z", step_output: { result_markdown: "2024-10-27T01:30:00Z" } }))
    .toThrow();
});

test("AC-3: the consumer refuses a step output that differs from the execution result", () => {
  expect(() => consumeBerlinCutoff({ result_markdown: "2024-10-27T00:30:00Z", step_output: { result_markdown: "2024-10-27T01:30:00Z" } }))
    .toThrow();
});

test("AC-3: the consumer refuses an unparseable or local-only result", () => {
  expect(() => consumeBerlinCutoff({ result_markdown: "2024-10-27T02:30:00", step_output: { result_markdown: "2024-10-27T02:30:00" } }))
    .toThrow();
  expect(() => consumeBerlinCutoff({ result_markdown: null, step_output: null })).toThrow();
});

test("Edge: the Berlin suite without Docker exits 77 with a blocked receipt", async () => {
  const suite = catalog.suites[berlinSuite];
  const dir = mkdtempSync("/tmp/qa14483-");
  try {
    writeFileSync(`${dir}/spec-results.json`, JSON.stringify({ cases: [{ id: berlin, status: "passed" }] }));
    const child = Bun.spawn([...suite.command, dir], {
      env: { ...process.env, QA_BUSINESS_DOCKER: "/missing/docker" }, stdout: "pipe", stderr: "pipe",
    });
    expect(await child.exited).toBe(77);
    expect(JSON.parse(readFileSync(`${dir}/spec-results.json`, "utf8")).cases).toEqual([
      { id: berlin, status: "blocked", reason: expect.stringContaining("Docker") },
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Edge: the business-data wrapper still refuses an unknown journey", async () => {
  const dir = mkdtempSync("/tmp/qa14483-");
  try {
    const child = Bun.spawn(["bash", "qa/business-data/decisions.sh", "unknown-journey", dir], { stdout: "pipe", stderr: "pipe" });
    expect(await child.exited).toBe(2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---- Audit journeys: the pure verdict ----

const entry = (id, action, resource_type, resource_id, ts, actor_id = "usr_a") => ({ id, action, resource_type, resource_id, actor_id, ts });
const tasks = [entry("aud_t1", "task.created", "task", "tsk_1", "2026-12-21T08:00:00.100Z"),
  entry("aud_t2", "task.created", "task", "tsk_2", "2026-12-21T08:00:00.200Z")];
const rotation = entry("aud_k", "api_key.rotated", "api_key", "key_1", "2026-12-21T08:00:00.300Z");
const keyCreated = entry("aud_k2", "api_key.created", "api_key", "key_2", "2026-12-21T08:00:00.300Z");
const control = entry("aud_u", "user.created", "user", "usr_c", "2026-12-21T08:00:00.400Z");
const mixedOk = {
  actor: "usr_a", fixtures: { task: ["tsk_1", "tsk_2"], api_key: ["key_1"], user: ["usr_c"] },
  window: { ts_from: "2026-12-21T08:00:00.100Z", ts_to: "2026-12-21T08:00:00.401Z" },
  details: [...tasks, rotation, control], control: "aud_u",
  unfiltered: [control, keyCreated, rotation, ...tasks],
  selected: [keyCreated, rotation, ...tasks],
};

test("AC-1: a type query returning exactly the task and API key union without the control passes", () => {
  expect(selectedTypes).toEqual(["task", "api_key"]);
  expect(judge(0, mixedOk)).toMatchObject({ status: "passed", expected: expected[0] });
});

test("AC-1: a type query that also returns the control user entry fails", () => {
  const row = judge(0, { ...mixedOk, selected: [...mixedOk.selected, control] });
  expect(row.status).toBe("failed");
  expect(row.actual).toContain("control user");
});

test("AC-1: a type query that keeps only one of the two types fails", () => {
  const row = judge(0, { ...mixedOk, selected: tasks });
  expect(row.status).toBe("failed");
  expect(row.actual).toContain("union");
});

test("AC-1: a type query that ignores the filter and returns every type fails", () => {
  expect(judge(0, { ...mixedOk, selected: mixedOk.unfiltered }).status).toBe("failed");
});

test("AC-1: a control that is not recorded under the same actor and window fails", () => {
  expect(judge(0, { ...mixedOk, unfiltered: mixedOk.unfiltered.filter((row) => row.id !== "aud_u") }).status).toBe("failed");
  expect(judge(0, { ...mixedOk, control: null, details: mixedOk.details.slice(0, 3) }).status).toBe("failed");
});

test("AC-1: a missing rotation or task entry, or another actor in a detail, fails", () => {
  expect(judge(0, { ...mixedOk, details: [...tasks, control] }).status).toBe("failed");
  expect(judge(0, { ...mixedOk, details: [tasks[0], rotation, control] }).status).toBe("failed");
  expect(judge(0, { ...mixedOk, details: [...tasks, { ...rotation, actor_id: "usr_other" }, control] }).status).toBe("failed");
});

const queueOk = {
  runs: { control: "exe_c", target: "exe_q" },
  admitted: { control: "succeeded", target: "queued" },
  statuses: { control: "succeeded", target: "succeeded" },
  entries: {
    control: { id: "aud_c", resource_id: "exe_c", origin_source: "api", execution_source: "api" },
    target: { id: "aud_q", resource_id: "exe_q", origin_source: "api", execution_source: "queue" },
  },
  combined: ["aud_q"],
};
const withEntry = (name, patch) => ({ ...queueOk, entries: { ...queueOk.entries, [name]: { ...queueOk.entries[name], ...patch } } });

test("AC-2: a queued run with API origin and queue source next to an API control passes", () => {
  expect(judge(1, queueOk)).toMatchObject({ status: "passed", expected: expected[1] });
});

test("AC-2: a queued run that loses its API origin fails", () => {
  const row = judge(1, withEntry("target", { origin_source: "queue" }));
  expect(row.status).toBe("failed");
  expect(row.actual).toContain("origin queue");
  expect(judge(1, withEntry("target", { origin_source: null })).status).toBe("failed");
});

test("AC-2: a queued run recorded with API as its immediate source fails", () => {
  const row = judge(1, withEntry("target", { execution_source: "api" }));
  expect(row.status).toBe("failed");
  expect(row.actual).toContain("immediate source api");
});

test("AC-2: a synchronous control recorded with queue as its immediate source fails", () => {
  expect(judge(1, withEntry("control", { execution_source: "queue" })).status).toBe("failed");
});

test("AC-2: a combined search that includes the control or misses the target fails", () => {
  expect(judge(1, { ...queueOk, combined: ["aud_q", "aud_c"] }).status).toBe("failed");
  expect(judge(1, { ...queueOk, combined: [] }).status).toBe("failed");
});

test("AC-2: a run that was not queued, did not succeed or left no completion entry fails", () => {
  expect(judge(1, { ...queueOk, admitted: { ...queueOk.admitted, target: "succeeded" } }).status).toBe("failed");
  expect(judge(1, { ...queueOk, statuses: { ...queueOk.statuses, target: "failed" } }).status).toBe("failed");
  expect(judge(1, { ...queueOk, entries: { ...queueOk.entries, target: null } }).status).toBe("failed");
  expect(judge(1, { ...queueOk, entries: { ...queueOk.entries, control: null } }).status).toBe("failed");
});

// ---- Audit journeys: exercise against an in-memory Engine ----

// A minimal Engine with the audit contract and switchable faults.
function engine(faults = {}) {
  const log = [];
  let clock = Date.parse("2026-12-21T08:00:00.000Z"), counter = 0;
  const id = (prefix) => `${prefix}_${++counter}`;
  const keys = new Map(), executions = new Map();
  const record = (fields) => log.push({ id: id("aud"), ts: new Date(clock += 10).toISOString(), ...fields });
  const principal = (options) => options.key ? keys.get(options.key) : { owner: "usr_owner", auditor: "usr_auditor" }[options.as];
  const parse = (path) => { const url = new URL("http://engine" + path); return [url.pathname, Object.fromEntries(url.searchParams)]; };
  const list = (filters) => {
    const types = filters.resource_types?.split(",");
    return log.filter((row) => (!filters.actor_id || row.actor_id === filters.actor_id)
      && (!filters.action || row.action === filters.action)
      && (!filters.workflow_id || row.workflow_id === filters.workflow_id)
      && (!filters.ts_from || row.ts >= filters.ts_from) && (!filters.ts_to || row.ts < filters.ts_to)
      && (!types || faults.ignoreTypes || types.includes(row.resource_type) || (faults.leakControl && row.resource_type === "user"))
      && (!filters.origin_source || row.origin_source === filters.origin_source)
      && (!filters.execution_source || row.execution_source === filters.execution_source));
  };
  const request = async (path, options = {}) => {
    const [route, filters] = parse(path);
    const actor = principal(options);
    const body = options.body;
    if (route === "/v1/audit-log") return { items: list(filters).toReversed() };
    if (route.startsWith("/v1/audit-log/")) return log.find((row) => row.id === route.split("/")[3]);
    if (route === "/v1/identity/users") {
      const user = { id: id("usr"), status: "active" };
      record({ action: "user.created", resource_type: "user", resource_id: user.id, actor_id: actor });
      return user;
    }
    if (route === "/v1/identity/api-keys") {
      const key = { id: id("key"), plaintext_key: id("secret") };
      keys.set(key.plaintext_key, body.owner_id);
      return key;
    }
    if (route.endsWith("/rotate")) {
      const next = { id: id("key"), plaintext_key: id("secret") };
      keys.set(next.plaintext_key, actor);
      record({ action: "api_key.rotated", resource_type: "api_key", resource_id: route.split("/")[4], actor_id: actor });
      record({ action: "api_key.created", resource_type: "api_key", resource_id: next.id, actor_id: actor });
      return { new: next };
    }
    if (route === "/v1/tasks") {
      const task = { id: id("tsk") };
      record({ action: "task.created", resource_type: "task", resource_id: task.id, actor_id: actor });
      return task;
    }
    if (route === "/v1/workflows/drafts") return { workflow_id: id("wf"), version_id: id("ver") };
    if (route.endsWith("/authority-preview")) return { digest: "sha256:x", suggested_bounds: {} };
    if (route === "/v1/executions") {
      const run = { execution_id: id("exe"), status: body.async ? "queued" : "succeeded", workflow_id: body.workflow_id };
      const queued = body.async;
      executions.set(run.execution_id, { status: "succeeded" });
      record({ action: "execution.completed", resource_type: "execution", resource_id: run.execution_id, actor_id: actor,
        workflow_id: body.workflow_id,
        origin_source: queued && faults.originLost ? "queue" : "api",
        execution_source: queued && !faults.queueSourceLost ? "queue" : faults.controlQueued ? "queue" : "api" });
      return { execution_id: run.execution_id, status: run.status };
    }
    if (route.startsWith("/v1/executions/")) return { id: route.split("/")[3], ...executions.get(route.split("/")[3]) };
    throw new Error("unexpected route " + route);
  };
  return {
    request,
    session: (path, options) => (path.endsWith("/execution-authorities") ? Promise.resolve({ id: "auth_1" }) : request(path, options)),
    wait: async () => {},
  };
}

test("AC-1: exercise against a correct Engine passes, and against faulty type filters fails", async () => {
  expect(judge(0, await exercise(0, engine())).status).toBe("passed");
  expect(judge(0, await exercise(0, engine({ ignoreTypes: true }))).status).toBe("failed");
  const leaked = judge(0, await exercise(0, engine({ leakControl: true })));
  expect(leaked.status).toBe("failed");
  expect(leaked.actual).toContain("control user");
});

test("AC-2: exercise against a correct Engine passes, and against lost queue attribution fails", async () => {
  expect(judge(1, await exercise(1, engine())).status).toBe("passed");
  expect(judge(1, await exercise(1, engine({ queueSourceLost: true }))).status).toBe("failed");
  expect(judge(1, await exercise(1, engine({ originLost: true }))).status).toBe("failed");
  expect(judge(1, await exercise(1, engine({ controlQueued: true }))).status).toBe("failed");
});
