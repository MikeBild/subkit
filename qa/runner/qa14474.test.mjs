import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import {
  decisionGoals,
  foldCriterion,
  selectGoals,
} from "../business-data/decision-goals.mjs";
import { exercise, expected, ids as auditIds, judge } from "../http-audit/qa14474/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const fold = "appointment-select-later-dst-fold";
const [completions, renamed] = auditIds;
const ids = [fold, completions, renamed];
const journeys = catalog.journeys;
const journey = (id) => journeys.find((row) => row.id === id);

for (const [index, id] of ids.entries()) {
  test(`AC-${index + 1}/AC-4: ${id} is automated in a catalog suite that --only selects`, () => {
    expect(journey(id)?.status).toBe("automated");
    const suite = catalog.suites[journey(id).suite];
    expect(suite.cases).toContain(id);
    expect(suite.subjects).toContain("main");
    expect(selectedCases(catalog, journey(id).suite, { kind: "main" }, [id])).toEqual([id]);
  });

  test(`Rules: ${id} journey text is English and keeps its criterion`, () => {
    expect(germanTextLines(JSON.stringify(journey(id), null, 1))).toEqual([]);
  });
}

test("AC-1: the DST-fold suite runs only its journey through the decisions wrapper", () => {
  const suite = catalog.suites[journey(fold).suite];
  expect(suite.kind).toBe("receipt");
  expect(suite.cases).toEqual([fold]);
  expect(suite.command).toEqual(["bash", "qa/business-data/decisions.sh", fold]);
});

test("AC-2/AC-3: both audit journeys share one launcher suite", () => {
  expect(journey(completions).suite).toBe(journey(renamed).suite);
  const suite = catalog.suites[journey(renamed).suite];
  expect(suite.kind).toBe("launcher");
  expect(suite.cases).toEqual(auditIds);
});

test("AC-1: the DST-fold goal expects the literal criterion values", () => {
  // 01:30 New York happens twice on 2026-11-01; the later one is EST (UTC−05:00) = 06:30Z,
  // which Phoenix (MST, UTC−07:00, no DST) shows as 23:30 on 31 October.
  expect(foldCriterion).toEqual({
    confirmed: "2026-11-01T01:30-05:00",
    instant: "2026-11-01T06:30:00Z",
    recipient: "2026-10-31T23:30-07:00",
  });
  const goal = decisionGoals().find((row) => row.id === fold);
  expect(JSON.parse(goal.expected)).toMatchObject(foldCriterion);
  expect(goal.rejectedInput).not.toHaveProperty("choice");
  expect(goal.input.choice).toBe("later");
});

test("AC-1: the independent consumer refuses the earlier instance or a wrong recipient", async () => {
  const goal = decisionGoals().find((row) => row.id === fold);
  const good = JSON.parse(goal.expected);
  expect((await goal.consumer({ result_markdown: JSON.stringify(good) }, null, goal.input)).criterion)
    .toEqual(foldCriterion);
  const earlier = { ...good, confirmed: "2026-11-01T01:30-04:00", instant: "2026-11-01T05:30:00Z",
    recipient: "2026-10-31T22:30-07:00" };
  await expect(goal.consumer({ result_markdown: JSON.stringify(earlier) }, null, goal.input)).rejects.toThrow();
  const otherRecipient = { ...good, recipient: "2026-10-31T23:30-06:00" };
  await expect(goal.consumer({ result_markdown: JSON.stringify(otherRecipient) }, null, goal.input)).rejects.toThrow();
});

test("AC-1/AC-4: the decisions harness selects the DST-fold journey alone", () => {
  expect(selectGoals(decisionGoals(), fold).map((row) => row.id)).toEqual([fold]);
});

test("Edge: the DST-fold suite without Docker exits 77 with a blocked receipt", async () => {
  const suite = catalog.suites[journey(fold).suite];
  const dir = mkdtempSync("/tmp/qa14474-");
  try {
    writeFileSync(`${dir}/spec-results.json`, JSON.stringify({ cases: [{ id: fold, status: "passed" }] }));
    const child = Bun.spawn([...suite.command, dir], {
      env: { ...process.env, QA_BUSINESS_DOCKER: "/missing/docker" }, stdout: "pipe", stderr: "pipe",
    });
    expect(await child.exited).toBe(77);
    expect(JSON.parse(readFileSync(`${dir}/spec-results.json`, "utf8")).cases).toEqual([
      { id: fold, status: "blocked", reason: expect.stringContaining("Docker") },
    ]);
    expect(JSON.parse(readFileSync(`${dir}/teardown.json`, "utf8"))).toEqual({ database_started: false });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---- Audit journeys: the pure verdict ----

const completionsOk = {
  executions: { success: "exe_s", failure: "exe_f" },
  details: { exe_s: "succeeded", exe_f: "failed" },
  completions: [{ id: "aud_1", execution: "exe_s", result: "success" }, { id: "aud_2", execution: "exe_f", result: "error" }],
  errors: ["exe_f"],
  successes: ["exe_s"],
};

test("AC-2: the error filter selecting only the failed completion passes", () => {
  expect(judge(0, completionsOk)).toMatchObject({ status: "passed", expected: expected[0] });
});

test("AC-2: an error filter that also returns the successful control fails", () => {
  const row = judge(0, { ...completionsOk, errors: ["exe_s", "exe_f"] });
  expect(row.status).toBe("failed");
  expect(row.actual).toContain("exe_s");
});

test("AC-2: an error filter that misses the failed completion fails", () => {
  expect(judge(0, { ...completionsOk, errors: [] }).status).toBe("failed");
});

test("AC-2: a run detail that lost its terminal verdict fails", () => {
  expect(judge(0, { ...completionsOk, details: { exe_s: "succeeded", exe_f: "running" } }).status).toBe("failed");
  expect(judge(0, { ...completionsOk, details: { exe_s: "failed", exe_f: "failed" } }).status).toBe("failed");
});

test("AC-2: a success filter that returns the failure fails", () => {
  expect(judge(0, { ...completionsOk, successes: ["exe_s", "exe_f"] }).status).toBe("failed");
});

const renamedOk = {
  task: "tsk_1", decoy: "tsk_2",
  byOldNameBefore: ["tsk_1"], byOldName: ["tsk_1"], byNewName: ["tsk_1"], byId: ["tsk_1"], byDecoy: ["tsk_2"],
  entry: { id: "aud_1", resource_id: "tsk_1" }, created: "aud_1", updated: "aud_2", renamedTo: "Synthetic renamed review",
};

test("AC-3: the historical Unicode name finding exactly the same task passes", () => {
  expect(judge(1, renamedOk)).toMatchObject({ status: "passed", expected: expected[1] });
});

test("AC-3: a historical name that no longer finds the task fails", () => {
  const row = judge(1, { ...renamedOk, byOldName: [] });
  expect(row.status).toBe("failed");
  expect(row.actual).toMatch(/former name/i);
});

test("AC-3: percent and underscore treated as wildcards (decoy matched) fails", () => {
  expect(judge(1, { ...renamedOk, byOldName: ["tsk_1", "tsk_2"] }).status).toBe("failed");
  expect(judge(1, { ...renamedOk, byDecoy: ["tsk_1", "tsk_2"] }).status).toBe("failed");
});

test("AC-3: an entry detail that names another resource fails", () => {
  expect(judge(1, { ...renamedOk, entry: { id: "aud_1", resource_id: "tsk_2" } }).status).toBe("failed");
});

test("AC-3: a rename the product did not apply fails", () => {
  expect(judge(1, { ...renamedOk, renamedTo: "Révision 東京 100%_Nord" }).status).toBe("failed");
});

// ---- Audit journeys: exercise against an in-memory Engine ----

function engine({ errorFilterLeaks = false } = {}) {
  const calls = [];
  const tasks = new Map();
  const audit = [];
  let next = 0;
  const id = (prefix) => `${prefix}_${++next}`;
  const request = async (path, { as, method = "GET", body } = {}) => {
    calls.push({ as, method, path });
    const url = new URL("http://engine" + path);
    const query = Object.fromEntries(url.searchParams);
    if (method === "POST" && url.pathname === "/v1/executions") {
      const failed = body.definition.steps[0].expression.includes("throw");
      const execution = id("exe");
      audit.push({ id: id("aud"), action: "execution.completed", resource_type: "execution",
        resource_id: execution, result: failed ? "error" : "success" });
      tasks.set(execution, failed ? "failed" : "succeeded");
      return { execution_id: execution, status: failed ? "failed" : "succeeded" };
    }
    if (url.pathname.startsWith("/v1/executions/")) return { status: tasks.get(url.pathname.split("/")[3]) };
    if (method === "POST" && url.pathname === "/v1/tasks") {
      const task = { id: id("tsk"), name: body.name, revision: 1, names: [body.name] };
      tasks.set(task.id, task);
      audit.push({ id: id("aud"), action: "task.created", resource_type: "task", resource_id: task.id });
      return task;
    }
    if (method === "PUT" && url.pathname.startsWith("/v1/tasks/")) {
      const task = tasks.get(url.pathname.split("/")[3]);
      task.name = body.name; task.names.push(body.name); task.revision++;
      audit.push({ id: id("aud"), action: "task.updated", resource_type: "task", resource_id: task.id });
      return task;
    }
    if (url.pathname === "/v1/audit-log/resources") {
      const items = [...tasks.values()].filter((task) => typeof task === "object" &&
        (task.id === query.search || task.names.includes(query.search)));
      return { items: items.map((task) => ({ resource_id: task.id })) };
    }
    if (url.pathname === "/v1/audit-log")
      return { items: audit.filter((row) => (!query.action || row.action === query.action) &&
        (!query.resource_type || row.resource_type === query.resource_type) &&
        (!query.resource_id || row.resource_id === query.resource_id) &&
        (!query.result || row.result === query.result || (errorFilterLeaks && query.result === "error"))) };
    if (url.pathname.startsWith("/v1/audit-log/")) return audit.find((row) => row.id === url.pathname.split("/")[3]);
    throw new Error("unexpected " + method + " " + path);
  };
  return { calls, ports: { request, wait: async () => {} } };
}

test("AC-2: exercise launches as the writer and reads back as the independent auditor", async () => {
  const { calls, ports } = engine();
  const observation = await exercise(0, ports);
  expect(judge(0, observation).status).toBe("passed");
  expect(calls.filter((call) => call.method === "POST").every((call) => call.as === "writer")).toBe(true);
  expect(calls.filter((call) => call.method === "GET").every((call) => call.as === "auditor")).toBe(true);
});

test("AC-2: exercise reports a leaking error filter as failed", async () => {
  const { ports } = engine({ errorFilterLeaks: true });
  expect(judge(0, await exercise(0, ports)).status).toBe("failed");
});

test("AC-3: exercise renames as the writer and searches as the separate administrator", async () => {
  const { calls, ports } = engine();
  const observation = await exercise(1, ports);
  expect(judge(1, observation).status).toBe("passed");
  expect(calls.filter((call) => call.method !== "GET").every((call) => call.as === "writer")).toBe(true);
  expect(calls.filter((call) => call.method === "GET").every((call) => call.as === "auditor")).toBe(true);
  expect(calls.some((call) => call.path.includes(encodeURIComponent("Révision 東京 100%_Nord").replaceAll("%20", "+")))).toBe(true);
});
