import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { expected, ids, judgeBriefing, judgeFeedback, judgeHealth } from "../cockpit/qa14475/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const [briefing, feedback, health] = ids;
const journey = (id) => catalog.journeys.find((row) => row.id === id);
const suiteName = "launcher-qa14475-cockpit";

for (const [index, id] of ids.entries()) {
  test(`AC-${index + 1}/AC-4: ${id} is automated in a catalog suite that --only selects`, () => {
    expect(journey(id)?.status).toBe("automated");
    expect(journey(id).suite).toBe(suiteName);
    const suite = catalog.suites[suiteName];
    expect(suite.cases).toContain(id);
    expect(suite.subjects).toContain("main");
    expect(selectedCases(catalog, suiteName, { kind: "main" }, [id])).toEqual([id]);
  });

  test(`Rules: ${id} journey text is English and keeps its criterion`, () => {
    expect(germanTextLines(JSON.stringify(journey(id), null, 1))).toEqual([]);
    expect(journey(id).criteria).toEqual([expected[index]]);
    expect(journey(id).expected).toBe(expected[index]);
  });
}

test("AC-1..3: the three journeys share one launcher suite on the release pin", () => {
  const suite = catalog.suites[suiteName];
  expect(suite.kind).toBe("launcher");
  expect(suite.command).toEqual(["bash", "qa/cockpit/qa14475/local.sh"]);
  expect(suite.cases).toEqual(ids);
});

// ---- Journey 1: the pure verdict ----

const slug = "titanium-checklist";
const title = "Titanium checklist";
const briefingOk = () => ({
  title, slug, sourceId: "ks_1",
  draft: { inventory: { domains: ["inventory"], knowledge_sources: [] }, research: { domains: ["research"], knowledge_sources: [] },
    search: { results: [] } },
  confirmed: { status: "confirmed", inventory: { domains: ["inventory"], knowledge_sources: [slug] },
    research: { domains: ["research"], knowledge_sources: [] }, search: { results: [{ title, id: "ks_1" }] } },
  extended: { inventory: { domains: ["inventory", "supply"], knowledge_sources: [slug] }, research: { domains: ["research"], knowledge_sources: [] } },
});

test("AC-1: a draft that stays hidden, then is found by inventory only, passes", () => {
  expect(judgeBriefing(briefingOk())).toMatchObject({ status: "passed", expected: expected[0] });
});

test("AC-1: a draft visible to the MCP search before confirmation fails", () => {
  const o = briefingOk();
  o.draft.search = { results: [{ title }] };
  expect(judgeBriefing(o)).toMatchObject({ status: "failed", actual: expect.stringContaining("before confirmation") });
});

test("AC-1: a draft listed in the inventory briefing before confirmation fails", () => {
  const o = briefingOk();
  o.draft.inventory.knowledge_sources = [slug];
  expect(judgeBriefing(o).status).toBe("failed");
});

test("AC-1: inventory that does not find the confirmed source fails", () => {
  const o = briefingOk();
  o.confirmed.inventory.knowledge_sources = [];
  expect(judgeBriefing(o)).toMatchObject({ status: "failed", actual: expect.stringContaining("does not list") });
});

test("AC-1: an MCP search that does not cite the confirmed source fails", () => {
  const o = briefingOk();
  o.confirmed.search = { results: [] };
  expect(judgeBriefing(o).status).toBe("failed");
});

test("AC-1: losing the source when supply is added fails", () => {
  const o = briefingOk();
  o.extended.inventory.knowledge_sources = [];
  expect(judgeBriefing(o)).toMatchObject({ status: "failed", actual: expect.stringContaining("lost") });
});

test("AC-1: an extension that does not keep both domains fails", () => {
  const o = briefingOk();
  o.extended.inventory.domains = ["supply"];
  expect(judgeBriefing(o).status).toBe("failed");
});

test("AC-1: research that sees the inventory source or changes its domains fails", () => {
  const leaked = briefingOk();
  leaked.confirmed.research.knowledge_sources = [slug];
  expect(judgeBriefing(leaked)).toMatchObject({ status: "failed", actual: expect.stringContaining("research") });
  const widened = briefingOk();
  widened.extended.research.domains = ["research", "supply"];
  expect(judgeBriefing(widened).status).toBe("failed");
});

test("AC-1: a proposal that is not confirmed fails", () => {
  const o = briefingOk();
  o.confirmed.status = "pending";
  expect(judgeBriefing(o).status).toBe("failed");
});

// ---- Journey 2: the pure verdict ----

const stored = { title: "Bug report: x", body: "x", collected_by: { kind: "anonymous", id: null }, attachment: "abc" };
const feedbackOk = () => ({
  first: { http: 201, id: "fb_1", intake: "it_1", replayed: false },
  retry: { http: 201, id: "fb_1", intake: "it_1", replayed: true },
  distinct: { http: 201, id: "fb_2", intake: "it_2", replayed: false },
  inbox: { afterFirst: ["it_1"], afterRetry: ["it_1"], final: ["it_2", "it_1"] },
  stored: { beforeRetry: { ...stored }, afterRetry: { ...stored } },
});

test("AC-2: a retry that returns the stored report and a new ID that adds one entry pass", () => {
  expect(judgeFeedback(feedbackOk())).toMatchObject({ status: "passed", expected: expected[1] });
});

test("AC-2: a retry that files a second report fails", () => {
  const o = feedbackOk();
  o.retry = { http: 201, id: "fb_3", intake: "it_3", replayed: false };
  o.inbox.afterRetry = ["it_1", "it_3"];
  expect(judgeFeedback(o)).toMatchObject({ status: "failed", actual: expect.stringContaining("instead of the stored") });
});

test("AC-2: a retry that is refused fails", () => {
  const o = feedbackOk();
  o.retry = { http: 409, code: "duplicate_request" };
  expect(judgeFeedback(o).status).toBe("failed");
});

test("AC-2: a retry that changes the stored report fails", () => {
  const o = feedbackOk();
  o.stored.afterRetry.attachment = null;
  expect(judgeFeedback(o)).toMatchObject({ status: "failed", actual: expect.stringContaining("changed") });
});

test("AC-2: a new ID that is replayed as the old report fails", () => {
  const o = feedbackOk();
  o.distinct = { http: 201, id: "fb_1", intake: "it_1", replayed: true };
  o.inbox.final = ["it_1"];
  expect(judgeFeedback(o).status).toBe("failed");
});

test("AC-2: a first acceptance that is not stored fails", () => {
  const o = feedbackOk();
  o.inbox.afterFirst = [];
  expect(judgeFeedback(o).status).toBe("failed");
});

// ---- Journey 3: the pure verdict ----

const up = { status: 200, ok: true };
const down = { status: 200, ok: false };
const healthOk = () => ({
  before: down, armed: up, first: { admission: 202, id: "exe_1", completed: true }, depleted: down, independent: down,
  reopened: up, second: { admission: 202, id: "exe_2", completed: true }, final: down, provider: { atDepletion: 1, total: 2 },
});

test("AC-3: health false, true, false after the run, true after a new approval passes", () => {
  expect(judgeHealth(healthOk())).toMatchObject({ status: "passed", expected: expected[2] });
});

for (const [name, value, hint] of [
  ["before", up, "before health"],
  ["armed", down, "armed health"],
  ["depleted", up, "depleted health"],
  ["independent", up, "independent health"],
  ["reopened", down, "reopened health"],
  ["final", up, "final health"],
  ["armed", { status: 503, ok: true }, "HTTP 503"],
]) {
  test(`AC-3: ${name} health ${JSON.stringify(value)} fails`, () => {
    expect(judgeHealth({ ...healthOk(), [name]: value })).toMatchObject({ status: "failed", actual: expect.stringContaining(hint) });
  });
}

test("AC-3: a run refused while approval is usable fails", () => {
  expect(judgeHealth({ ...healthOk(), first: { admission: 403, completed: false } }).status).toBe("failed");
});

test("AC-3: the independent provider seeing more requests than runs fails", () => {
  expect(judgeHealth({ ...healthOk(), provider: { atDepletion: 2, total: 3 } }).status).toBe("failed");
});

// ---- The suite: blocked environment and the Engine-log check ----

test("Edge: without a database the suite exits 77 with one blocked verdict per selected journey", async () => {
  const dir = mkdtempSync("/tmp/qa14475-");
  try {
    writeFileSync(`${dir}/reservation.json`, JSON.stringify({ selectedCases: [feedback, health] }));
    // No external database and no Docker on PATH: the environment cannot run the suite.
    const env = { ...process.env, PATH: process.env.PATH.split(":").filter((p) => !p.includes("docker")).join(":") };
    delete env.QA_EXTERNAL_DATABASE_URL;
    const child = Bun.spawn(["bash", "qa/cockpit/qa14475/local.sh", dir], { env, stdout: "pipe", stderr: "pipe" });
    expect(await child.exited).toBe(77);
    const receipt = JSON.parse(readFileSync(`${dir}/result.json`, "utf8"));
    expect(receipt.status).toBe("blocked");
    expect(receipt.attempts.map((row) => [row.id, row.status])).toEqual([[feedback, "blocked"], [health, "blocked"]]);
    expect(receipt.attempts[0].reason).toContain("PostgreSQL");
    expect(JSON.parse(readFileSync(`${dir}/process-teardown.json`, "utf8"))).toEqual({ remaining_processes: 0 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const verify = async (attempt, log) => {
  const dir = mkdtempSync("/tmp/qa14475-verify-");
  try {
    writeFileSync(`${dir}/attempt.json`, JSON.stringify(attempt));
    writeFileSync(`${dir}/engine.raw`, log.map((row) => JSON.stringify(row)).join("\n"));
    const child = Bun.spawn(["python3", "qa/cockpit/qa14475/verify.py", `${dir}/engine.raw`, dir], { stdout: "pipe", stderr: "pipe" });
    expect(await child.exited).toBe(0);
    return JSON.parse(readFileSync(`${dir}/result.json`, "utf8"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};
const ts = "2026-12-19T10:00:01Z";
const attempt = (executions = ["exe_1"]) => ({
  started: "2026-12-19T10:00:00Z", finished: "2026-12-19T10:00:09Z",
  http: [{ method: "GET", path: "/v1/health", status: 200 }], executions,
  attempts: [{ id: health, status: "passed" }], verdict_before_log_check: "passed",
});
const logged = (extra = []) => [
  { ts, action: "request.completed", method: "GET", path: "/v1/health", status_code: 200 },
  { ts, action: "request.completed", method: "GET", path: "/cockpit/assets/app.js", status_code: 200 },
  { ts, module: "executions", action: "execution.completed", execution_id: "exe_1" },
  ...extra,
];

test("Readback: claimed calls in the log pass; browser and CLI traffic is only counted", async () => {
  const result = await verify(attempt(), logged());
  expect(result.status).toBe("passed");
  expect(result.attempts[0].status).toBe("passed");
  expect(result.engine_log_missing).toEqual([]);
  expect(result.engine_log_unclaimed).toBe(1);
  expect(result).not.toHaveProperty("engine_log_unexpected");
});

test("Readback: a claimed call missing from the Engine log is inconclusive", async () => {
  const result = await verify(attempt(), logged().slice(1));
  expect(result.status).toBe("inconclusive");
  expect(result.attempts[0].status).toBe("inconclusive");
});

test("Readback: an execution the journey did not start fails the journey", async () => {
  const result = await verify(attempt(), logged([{ ts, action: "execution.completed", execution_id: "exe_2" }]));
  expect(result.status).toBe("failed");
  expect(result.attempts[0].status).toBe("failed");
});

test("Readback: a failed sibling journey leaves a passed journey passed", async () => {
  const receipt = attempt();
  receipt.attempts = [{ id: feedback, status: "passed" }, { id: health, status: "failed" }];
  receipt.verdict_before_log_check = "failed";
  const result = await verify(receipt, logged());
  expect(result.status).toBe("failed");
  expect(result.attempts.map((row) => row.status)).toEqual(["passed", "failed"]);
});
