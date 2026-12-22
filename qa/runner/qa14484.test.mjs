import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { expected, ids, judgeDelegate, judgeInspection, judgeRestore } from "../cockpit/qa14484/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const [, restore, delegate] = ids;
const journey = (id) => catalog.journeys.find((row) => row.id === id);
const suiteName = "launcher-qa14484-cockpit";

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
    expect(journey(id).source.path).toBe("qa/cockpit/qa14484/journey.mjs");
  });
}

test("AC-1..3: the three journeys share one launcher suite on the release pin", () => {
  const suite = catalog.suites[suiteName];
  expect(suite.kind).toBe("launcher");
  expect(suite.command).toEqual(["bash", "qa/cockpit/qa14484/local.sh"]);
  expect(suite.cases).toEqual(ids);
});

// ---- Journey 1: the pure verdict ----

const callerA = "11111111-1111-4111-8111-111111111111";
const callerB = "22222222-2222-4222-8222-222222222222";
const appView = (id, workflow) => ({
  id, ready: true, checks: [{ key: "settings", ok: true }, { key: "execution_authority", ok: true }],
  users: { count: 1 }, workflows: [{ id: workflow }], budget_today: { consumed: 1, reserved: 0 },
});
const deployment = (id, workflow, bucket, limit, caller) => ({
  fixture: { id, workflow, bucket, limit, caller },
  cli: { show: appView(id, workflow), showCallers: [caller], users: [caller] },
  http: appView(id, workflow),
  budget: { http: 200, usedToday: 1, dailyLimit: limit },
  ledger: [{ product_id: id, bucket, state: "committed", principal_id: caller }],
  cockpit: { id, users: "1", readiness: "Ready" },
});
const inspectionOk = () => ({
  apps: [
    deployment("cedar-dispatch", "wf-a", "cedar-baseline", 9, callerA),
    deployment("cedar-dispatch-preview", "wf-b", "cedar-preview", 12, callerB),
  ],
});

test("AC-1: two deployments whose CLI, HTTP, ledger and Cockpit agree pass", () => {
  expect(judgeInspection(inspectionOk())).toMatchObject({ status: "passed", expected: expected[0] });
});

for (const [name, change, hint] of [
  ["a CLI detail that differs from HTTP", (a) => { a.cli.show = { ...a.cli.show, ready: false }; }, "CLI app detail"],
  ["a CLI caller that is not the HTTP caller", (a) => { a.cli.users = [callerB]; }, "not the HTTP caller"],
  ["the other deployment's workflow", (a) => { a.http.workflows = [{ id: "wf-b" }]; a.cli.show = a.http; }, "workflows"],
  ["a failing readiness check", (a) => { a.http.checks[1].ok = false; a.http.ready = false; a.cli.show = a.http; }, "not ready"],
  ["usage of the other deployment", (a) => { a.http.budget_today = { consumed: 2, reserved: 0 }; a.cli.show = a.http; }, "usage"],
  ["a reserved unit", (a) => { a.http.budget_today = { consumed: 1, reserved: 1 }; a.cli.show = a.http; }, "reserved=1"],
  ["the preview's daily limit", (a) => { a.budget.dailyLimit = 12; }, "caller budget"],
  ["a ledger unit in the preview bucket", (a) => { a.ledger[0].bucket = "cedar-preview"; }, "ledger"],
  ["a ledger unit of another caller", (a) => { a.ledger[0].principal_id = callerB; }, "ledger"],
  ["a missing ledger unit", (a) => { a.ledger = []; }, "ledger"],
  ["a Cockpit row that shows no caller", (a) => { a.cockpit.users = "0"; }, "Cockpit"],
  ["a Cockpit row that is not ready", (a) => { a.cockpit.readiness = "Not ready"; }, "Cockpit"],
]) {
  test(`AC-1: ${name} fails`, () => {
    const o = inspectionOk();
    change(o.apps[0]);
    expect(judgeInspection(o)).toMatchObject({ status: "failed", actual: expect.stringContaining(hint) });
  });
}

test("AC-1: two apps that share one caller fail", () => {
  const o = inspectionOk();
  const shared = deployment("cedar-dispatch-preview", "wf-b", "cedar-preview", 12, callerA);
  o.apps[1] = shared;
  expect(judgeInspection(o)).toMatchObject({ status: "failed", actual: expect.stringContaining("share caller") });
});

// ---- Journey 2: the pure verdict ----

const ran = (version, policy) => ({ completed: true, version, policy });
const restoreOk = () => ({
  versions: { original: "v1", current: "v2", restored: "v3", preview: "p1" },
  updated: ran("v2", "updated"),
  revocation: { http: 200 },
  afterRevoke: { http: 403, code: "execution_authority_revoked", receipt: false },
  afterRemoval: { http: 401, code: "unauthorized", receipt: false },
  beforeApproval: { http: 403, code: "execution_authority_required", receipt: false },
  final: { ...ran("v3", "baseline"), caller: callerA },
  preview: { duringRevoke: ran("p1", "preview"), duringRemoval: ran("p1", "preview"), after: ran("p1", "preview") },
  callers: { initial: callerA, final: [callerA] },
  counts: { executions: 7, receipts: 7, ledger: 7 },
});

test("AC-2: only production loses access, returns baseline for the same caller, preview keeps working: passes", () => {
  expect(judgeRestore(restoreOk())).toMatchObject({ status: "passed", expected: expected[1] });
});

for (const [name, change, hint] of [
  ["production still runs after the revocation", (o) => { o.afterRevoke = { http: 202, receipt: true }; }, "after the revocation"],
  ["production keeps access without its configuration", (o) => { o.afterRemoval = { http: 200 }; }, "configuration was removed"],
  ["the restored version runs before its approval", (o) => { o.beforeApproval = { http: 202, receipt: true }; }, "before its approval"],
  ["the preview refused during the revocation", (o) => { o.preview.duringRevoke = { completed: false, http: 403 }; }, "preview during the revocation"],
  ["the preview refused during the removal", (o) => { o.preview.duringRemoval = { completed: false, http: 401 }; }, "preview during the removal"],
  ["the preview moved to another version", (o) => { o.preview.after = ran("p2", "preview"); }, "preview after the restore"],
  ["the restored run answers the updated policy", (o) => { o.final = { ...ran("v3", "updated"), caller: callerA }; }, "renewed approval"],
  ["the restore that keeps the current version", (o) => { o.versions.restored = "v2"; o.final.version = "v2"; }, "CLI restore"],
  ["a new caller after the restore", (o) => { o.callers.final = [callerB]; o.final.caller = callerB; }, "caller changed"],
  ["a refusal that still reached the receiver", (o) => { o.afterRevoke.receipt = true; }, "reached the receiver"],
  ["receipts that disagree with the ledger", (o) => { o.counts.ledger = 8; }, "disagree"],
]) {
  test(`AC-2: ${name} fails`, () => {
    const o = restoreOk();
    change(o);
    expect(judgeRestore(o)).toMatchObject({ status: "failed", actual: expect.stringContaining(hint) });
  });
}

// ---- Journey 3: the pure verdict ----

const delegateId = "33333333-3333-4333-8333-333333333333";
const delegateOk = () => ({
  delegate: delegateId, saveHttp: 200, roleHttp: 200, delegateRole: "member",
  before: { settings: { user_id: delegateId, can_approve: false, updated_at: "t1" }, warningVisible: true,
    attention: { id: "att_1", reason: "version_awaiting_approval", waiting_on: null } },
  after: { settings: { user_id: delegateId, can_approve: true, updated_at: "t1" }, warningVisible: false,
    attention: { id: "att_1", reason: "version_awaiting_approval", waiting_on: { user_id: delegateId } },
    delegateView: { id: "att_1" } },
});

test("AC-3: an approval that stays with the requester, then names the saved delegate, passes", () => {
  expect(judgeDelegate(delegateOk())).toMatchObject({ status: "passed", expected: expected[2] });
});

for (const [name, change, hint] of [
  ["an approval routed to the ineligible delegate", (o) => { o.before.attention.waiting_on = { user_id: delegateId }; }, "before the role change the approval waits"],
  ["an ineligible delegate that can approve", (o) => { o.before.settings.can_approve = true; }, "before the role change the setup"],
  ["a delegate that had to be saved again", (o) => { o.after.settings.updated_at = "t2"; }, "saved again"],
  ["an approval that never names the delegate", (o) => { o.after.attention.waiting_on = null; }, "after the role change the approval waits"],
  ["a delegate still not eligible", (o) => { o.after.settings.can_approve = false; }, "after the role change the setup"],
  ["a new approval instead of the same one", (o) => { o.after.attention.id = "att_2"; }, "same approval"],
  ["a delegate who does not see the approval", (o) => { o.after.delegateView = null; }, "delegate does not see"],
  ["a refused role change", (o) => { o.roleHttp = 403; o.delegateRole = "enduser"; }, "role change answered"],
  ["a Cockpit warning that stays", (o) => { o.after.warningVisible = true; }, "still warns"],
]) {
  test(`AC-3: ${name} fails`, () => {
    const o = delegateOk();
    change(o);
    expect(judgeDelegate(o)).toMatchObject({ status: "failed", actual: expect.stringContaining(hint) });
  });
}

// ---- The suite: blocked environment ----

test("Edge: without a database the suite exits 77 with one blocked verdict per selected journey", async () => {
  const dir = mkdtempSync("/tmp/qa14484-");
  try {
    writeFileSync(`${dir}/reservation.json`, JSON.stringify({ selectedCases: [restore, delegate] }));
    // No external database and no Docker on PATH: the environment cannot run the suite.
    const env = { ...process.env, PATH: process.env.PATH.split(":").filter((p) => !p.includes("docker")).join(":") };
    delete env.QA_EXTERNAL_DATABASE_URL;
    const child = Bun.spawn(["bash", "qa/cockpit/qa14484/local.sh", dir], { env, stdout: "pipe", stderr: "pipe" });
    expect(await child.exited).toBe(77);
    const receipt = JSON.parse(readFileSync(`${dir}/result.json`, "utf8"));
    expect(receipt.status).toBe("blocked");
    expect(receipt.attempts.map((row) => [row.id, row.status])).toEqual([[restore, "blocked"], [delegate, "blocked"]]);
    expect(receipt.attempts[0].reason).toContain("PostgreSQL");
    expect(JSON.parse(readFileSync(`${dir}/process-teardown.json`, "utf8"))).toEqual({ remaining_processes: 0 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Readback: the ledger query is read-only and scoped to the journey's products", () => {
  const source = readFileSync("qa/cockpit/qa14484/ledger.mjs", "utf8");
  expect(source).toContain('sql.begin("read only"');
  expect(source).toContain("WHERE product_id IN");
  expect(source).not.toMatch(/\b(INSERT|UPDATE|DELETE|TRUNCATE|DROP)\b/);
});
