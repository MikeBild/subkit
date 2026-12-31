import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import {
  criteria,
  expected,
  ids,
  isFinalRunCard,
  judgeDeclineThenAllow,
  judgeDraftBeforeFinalRun,
} from "../cockpit/qa14516/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const journey = (id) => catalog.journeys.find((row) => row.id === id);
const suiteName = "launcher-qa14516-cockpit";
const spec = readFileSync("features/QA-14516-automate-4-cockpit-journeys/spec.md", "utf8");
const ac = { [ids[0]]: "AC-1", [ids[1]]: "AC-4" };

for (const id of ids) {
  test(`${ac[id]}/AC-5: ${id} runs in a catalog suite that --only selects`, () => {
    expect(["automated", "known-failing"]).toContain(journey(id)?.status);
    expect(journey(id).suite).toBe(suiteName);
    const suite = catalog.suites[suiteName];
    expect(suite.cases).toContain(id);
    expect(suite.subjects).toContain("main");
    expect(selectedCases(catalog, suiteName, { kind: "main" }, [id])).toEqual([id]);
  });

  test(`Rules: ${id} journey text is English and keeps the spec's criteria`, () => {
    expect(germanTextLines(JSON.stringify(journey(id), null, 1))).toEqual([]);
    expect(journey(id).criteria).toEqual(criteria[id]);
    for (const criterion of criteria[id]) expect(spec).toContain(criterion);
    expect(spec).toContain(journey(id).action);
    expect(spec).toContain(journey(id).persona);
    expect(spec).toContain(journey(id).channel);
    expect(spec).toContain(journey(id).given);
    expect(journey(id).source.path).toBe("qa/cockpit/qa14516/journey.mjs");
    // A journey that exposes a product defect names it.
    if (journey(id).status === "known-failing") expect(journey(id).reason?.length).toBeGreaterThan(40);
  });
}

test("AC-1/AC-4: both journeys share one browser launcher suite on the release pin", () => {
  const suite = catalog.suites[suiteName];
  expect(suite.kind).toBe("launcher");
  expect(suite.command).toEqual(["bash", "qa/cockpit/qa14516/local.sh"]);
  expect(suite.browser).toBe(true);
  expect(suite.cleanupReceipt).toBe(true);
  expect(suite.cases).toEqual(ids);
  expect(journey(ids[1]).expected).toBe(expected[1]);
});

test("Rules: the harness carries no German text", () => {
  for (const file of ["cases.mjs", "journey.mjs", "local.sh", "README.md"])
    expect(germanTextLines(readFileSync(`qa/cockpit/qa14516/${file}`, "utf8"))).toEqual([]);
});

/** Runs `judge` on a passing observation after `change` and expects one fault containing `hint`. */
function faults(judge, ok, cases, label) {
  for (const [name, change, hint] of cases) {
    test(`${label}: ${name} fails`, () => {
      const o = ok();
      change(o);
      expect(judge(o)).toMatchObject({ status: "failed", actual: expect.stringContaining(hint) });
    });
  }
}

// ---- Journey 1 ----

const pending = { id: "c1", tool_name: "ask_user_confirm", tool_call_id: "t1", intent_kind: "save_workflow_draft", kind: "save_workflow_draft" };
const finalCard = () => ({ id: "c1", kind: "confirm", state: "open", tool_name: "ask_user_confirm", tool_call_id: "t1", question: "Save, turn on in production and run once?", payload: {} });
const draftOk = () => ({
  askBeforeWriting: false,
  sent: { http: 200 },
  clicks: 0,
  timeline: [
    { added: [], cards: [], pending: null },
    { added: [{ id: "w1", lifecycle: "draft" }], cards: [finalCard()], pending },
  ],
  finalCard: true,
  addedIds: ["w1"],
  workflow: { id: "w1", name: "list-users", lifecycle: "draft", currentVersion: null, draftVersion: "v1" },
  executions: [],
  workspaceExecutions: [{ id: "e1", workflow_id: null, status: "succeeded", hold_writes: true, source_kind: "step" }],
  cards: [finalCard()],
  pending,
  cockpit: { openCards: 1, runNow: 1, listed: true },
});

test("AC-1: a draft saved without a click, nothing turned on or run, one final-run card passes", () => {
  expect(judgeDraftBeforeFinalRun(draftOk())).toMatchObject({ status: "passed", expected: expected[0] });
});

test("AC-1: the final-run card is the open card of the pending save-turn-on-run decision", () => {
  expect(isFinalRunCard(finalCard(), pending)).toBe(true);
  expect(isFinalRunCard({ ...finalCard(), state: "fulfilled" }, pending)).toBe(false);
  expect(isFinalRunCard(finalCard(), { ...pending, intent_kind: "save_connector" })).toBe(false);
  expect(isFinalRunCard({ ...finalCard(), id: "c2", tool_call_id: "t2" }, pending)).toBe(false);
  expect(isFinalRunCard(finalCard(), null)).toBe(false);
});

const otherCard = { id: "c0", kind: "confirm", state: "fulfilled", tool_name: "ask_user_confirm", tool_call_id: "t0", question: "Commit this 2-step workflow?", payload: {} };
faults(judgeDraftBeforeFinalRun, draftOk, [
  ["ask-before-writing still on", (o) => { o.askBeforeWriting = true; }, "ask-before-writing setting reads true"],
  ["a refused message", (o) => { o.sent.http = 500; }, "sent the message with HTTP 500"],
  ["no final-run card", (o) => { o.finalCard = false; o.cards = []; o.timeline[1].cards = []; o.pending = null; }, "no final-run card opened"],
  ["no workflow saved without a click", (o) => { o.addedIds = []; o.workflow = null; }, "no new workflow appears in Workflows"],
  ["two workflows saved", (o) => { o.addedIds = ["w1", "w2"]; }, "2 new workflows instead of one"],
  ["a workflow without a draft version", (o) => { o.workflow.draftVersion = null; }, "has no stored draft version"],
  ["a workflow that already has a live version", (o) => { o.workflow.currentVersion = "v1"; }, "already has a live version"],
  ["a workflow the Cockpit does not list", (o) => { o.cockpit.listed = false; }, "does not list"],
  ["a workflow turned on before the card", (o) => { o.workflow.lifecycle = "active"; }, "turned on"],
  ["a workflow turned on for a moment", (o) => { o.timeline[1].added[0].lifecycle = "active"; }, "turned on"],
  ["an execution of the workflow", (o) => { o.executions = [{ id: "e2", workflow_id: "w1", status: "running", hold_writes: false }]; }, "1 executions exist"],
  ["a workspace execution that writes", (o) => { o.workspaceExecutions[0].hold_writes = false; }, "1 executions exist"],
  ["a held execution of the workflow itself", (o) => { o.workspaceExecutions[0].workflow_id = "w1"; }, "1 executions exist"],
  ["a separate draft-save card before the final run", (o) => { o.timeline[0].cards = [{ ...otherCard, state: "open" }]; }, "besides the final-run card"],
  ["a second open card", (o) => { o.cards.push({ ...otherCard, state: "open" }); }, "instead of the final-run card alone"],
  ["two cards in the Cockpit", (o) => { o.cockpit.openCards = 2; }, "shows 2 open cards"],
  ["no final-run button in the Cockpit", (o) => { o.cockpit.runNow = 0; }, "shows 0 final-run buttons"],
  ["a click", (o) => { o.clicks = 1; }, "clicked 1 times"],
], "AC-1");

// ---- Journey 4 ----

const base = "http://127.0.0.1:4100";
const approvalOk = () => ({
  base,
  first: { status: "needs_confirm", toolCallId: "a1", approvalOrigin: base },
  beforeDecline: [],
  declined: { http: 200, heading: "Declined" },
  rejected: { protocolError: true, ok: false, code: "approval_declined", taskId: null },
  afterDecline: [],
  adminAfterDecline: [],
  second: { status: "needs_confirm", toolCallId: "a2", approvalOrigin: base },
  beforeAllow: [],
  allowed: { http: 200, heading: "Allowed" },
  confirmed: { protocolError: false, ok: true, code: null, taskId: "t1" },
  afterAllow: ["t1"],
  adminAfterAllow: ["t1"],
  runs: 0,
});

test("AC-4: Decline that stores nothing and Allow once that stores one task without a run passes", () => {
  expect(judgeDeclineThenAllow(approvalOk())).toMatchObject({ status: "passed", expected: expected[1] });
});

faults(judgeDeclineThenAllow, approvalOk, [
  ["a save without a question", (o) => { o.first = { status: "ok", toolCallId: null, approvalOrigin: null }; }, "first save_task request answered \"ok\""],
  ["an approval link to another origin", (o) => { o.first.approvalOrigin = "https://example.test"; }, "approval link points at"],
  ["a fresh request that reuses the declined approval", (o) => { o.second.toolCallId = "a1"; }, "reused the declined approval"],
  ["a pending request that already stored a task", (o) => { o.beforeDecline = ["t0"]; }, "a pending request already stored"],
  ["a Decline the page refused", (o) => { o.declined = { http: 409, heading: null }; }, "Decline on the approval page answered HTTP 409"],
  ["a declined request that still runs", (o) => { o.rejected = { protocolError: false, ok: true, code: null, taskId: "t0" }; }, "after Decline answered"],
  ["a declined request that stored a task", (o) => { o.afterDecline = ["t0"]; }, "after Decline the member's tasks hold"],
  ["a declined task the owner sees", (o) => { o.adminAfterDecline = ["t0"]; }, "after Decline the owner's task API lists"],
  ["a fresh pending request that already stored a task", (o) => { o.beforeAllow = ["t0"]; }, "fresh pending request already stored"],
  ["an Allow once the page refused", (o) => { o.allowed = { http: 500, heading: null }; }, "Allow once on the approval page answered HTTP 500"],
  ["an allowed request that stores nothing", (o) => { o.confirmed = { protocolError: true, ok: false, code: "approval_expired", taskId: null }; }, "after Allow once answered"],
  ["two stored tasks", (o) => { o.afterAllow = ["t0", "t1"]; }, "instead of exactly [\"t1\"]"],
  ["a task the owner does not see", (o) => { o.adminAfterAllow = []; }, "owner's task API lists []"],
  ["a stored task that started a run", (o) => { o.runs = 1; }, "has 1 runs instead of none"],
], "AC-4");

// ---- The suite: blocked environment ----

test("Edge: without a database the suite exits 77 with one blocked verdict per selected journey", async () => {
  const dir = mkdtempSync("/tmp/qa14516-");
  try {
    writeFileSync(`${dir}/reservation.json`, JSON.stringify({ selectedCases: ids }));
    // No external database and no Docker on PATH: the environment cannot run the suite.
    const env = { ...process.env, PATH: process.env.PATH.split(":").filter((p) => !p.includes("docker")).join(":") };
    delete env.QA_EXTERNAL_DATABASE_URL;
    const child = Bun.spawn(["bash", "qa/cockpit/qa14516/local.sh", dir], { env, stdout: "pipe", stderr: "pipe" });
    expect(await child.exited).toBe(77);
    const receipt = JSON.parse(readFileSync(`${dir}/result.json`, "utf8"));
    expect(receipt.status).toBe("blocked");
    expect(receipt.attempts.map((row) => [row.id, row.status])).toEqual(ids.map((id) => [id, "blocked"]));
    expect(receipt.attempts[0].reason).toContain("PostgreSQL");
    expect(JSON.parse(readFileSync(`${dir}/process-teardown.json`, "utf8"))).toEqual({ remaining_processes: 0 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
