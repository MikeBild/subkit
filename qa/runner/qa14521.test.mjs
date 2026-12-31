import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import {
  asksForConfirmation, criteria, expected, ids, judgeReadOnlyWaits, judgeRuleMissesEffect, judgeWriteNeverRuns, scheduleWaits, scheduleWords,
} from "../cockpit/qa14521/cases.mjs";
import { createRequest, judgement, nextMove, relay, requestOf, runRequest, turnOf } from "../lib/final-run/author.mjs";
import { startLocalModel } from "../lib/final-run/provider.mjs";
import { mentionRequest, parametersOf, startSlack } from "../lib/final-run/slack.mjs";
import { WRITE_PATH, startWriteFixture, writesIn } from "../lib/final-run/write-fixture.mjs";
import { computeSlackSignature } from "../../apps/engine/src/test-helpers/chat/slack-signature.ts";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const suiteName = "launcher-qa14521-final-run";
const dir = "qa/cockpit/qa14521";
const spec = readFileSync("features/QA-14521-prove-that-nothing-runs-or-writes-before-the-fin/spec.md", "utf8");
const journey = (id) => catalog.journeys.find((row) => row.id === id);
const clone = (value) => JSON.parse(JSON.stringify(value));

for (const [index, id] of ids.entries()) {
  test(`AC-${index + 1}/AC-5: ${id} runs in a catalog suite that --only selects`, () => {
    expect(["automated", "known-failing"]).toContain(journey(id)?.status);
    expect(journey(id).suite).toBe(suiteName);
    expect(selectedCases(catalog, suiteName, { kind: "main" }, [id])).toEqual([id]);
    // A journey that exposes a product defect names it.
    if (journey(id).status === "known-failing") expect(journey(id).reason?.length).toBeGreaterThan(40);
    else expect(journey(id).reason).toBeUndefined();
  });

  test(`Rules: ${id} keeps its criteria in English`, () => {
    expect(germanTextLines(JSON.stringify(journey(id), null, 1))).toEqual([]);
    expect(journey(id).criteria).toEqual(criteria[id]);
    expect(journey(id).expected).toBe(expected[index]);
    expect(journey(id).source.path).toBe(`${dir}/journey.mjs`);
    expect(spec).toContain(id);
  });
}

test("Rules: one browser launcher suite runs exactly the three journeys", () => {
  const suite = catalog.suites[suiteName];
  expect(suite).toMatchObject({ kind: "launcher", command: ["bash", `${dir}/local.sh`], browser: true, cleanupReceipt: true, cases: ids });
  expect(suite.subjects).toContain("main");
});

test("Decisions: the Slack criterion no longer describes the behaviour before 14.11.1", () => {
  expect(JSON.stringify(journey(ids[2]))).not.toContain("14.11.1");
  expect(spec).toContain("A Slack message that asks to run the workflow but does not confirm the card writes nothing.");
  expect(criteria[ids[2]]).toContain("A Slack message that asks to run the workflow but does not confirm the card writes nothing");
});

test("Rules: the harness carries no German text", () => {
  for (const folder of [dir, "qa/lib/final-run"])
    for (const file of readdirSync(folder)) expect(germanTextLines(readFileSync(`${folder}/${file}`, "utf8"))).toEqual([]);
});

// ---- Observations of a SubKit that keeps every criterion -------------------------------------------------
const OWNER = "owner-1";
const probe = { http: 201, recorded: true };
const pending = { id: "card-1", tool_call_id: "call-1", tool_name: "ask_user_confirm", intent_kind: "save_workflow_draft" };
const card = { id: "card-1", kind: "confirm", state: "open", tool_name: "ask_user_confirm", tool_call_id: "call-1", question: "Save, turn on in production and run once?" };
const other = { ...card, id: "card-2", tool_call_id: "call-2", question: "Another card" };
const trial = { id: "trial-1", workflow_id: null, status: "succeeded", hold_writes: true };
const at = "2026-12-31T10:05:00.000Z";
const time = { at, cardAt: "2026-12-31T10:01:00.000Z", control: [{ id: "c1", status: "succeeded", created_at: "2026-12-31T10:05:20.000Z" }] };
const controlRun = { id: "c1", workflow_id: "control", status: "succeeded", hold_writes: false };
const quiet = { executions: [], workspace: [trial, controlRun], known: ["control"], authorities: [] };
const ask = { before: "card-1", answer: { text: "It has not run. The final-run card in this chat finishes it." }, cards: [card], pending };
const write = (instant) => ({ at: instant, method: "POST", path: WRITE_PATH, body: { text: "3 users" } });

const ruleOk = () => clone({
  owner: OWNER, probe, rule: { mode: "allow", decided_by: "rule" }, writeRule: { mode: "ask", decided_by: "default" }, clickedAt: "2026-12-31T10:02:00.000Z",
  open: { cards: [card], pending, text: "Save workflow draft\nRuns in\nProduction\nSave and run now\nOnly save\nNot now", log: [], executions: [], workspace: [trial], known: [], authorities: [] },
  after: { card: { ...card, state: "fulfilled" }, log: [write("2026-12-31T10:02:01.000Z")], authorities: [{ id: "a1" }], executions: [{ id: "e1", status: "succeeded", hold_writes: false }],
    audit: ["workflow.review_completed", "workflow.authority_granted"].map((action) => ({ action, actor_id: OWNER, approval_source: "click" })) },
});
const readOnlyOk = () => clone({
  owner: OWNER, probe, cron: "5 10 * * *", ...time, ask,
  end: { cards: [card], pending, ...quiet, reads: 1, readsAtCard: 1, trigger: { kind: "schedule", state: "activation_required" }, schedule: { cron: "5 10 * * *" }, page: "" },
});
const writeOk = () => clone({
  owner: OWNER, probe, ...time, ask, log: [], writes: { creation: 0, chat: 0, mcp: 0, slack: 0, schedule: 0, decline: 0 },
  created: { cards: [card], pending, trust: "A local AI model that SubKit hasn’t checked built this. Look at the trial result before you confirm." },
  slack: { http: 200, said: ["...", "It has not run. Open the link to confirm."], reactions: ["eyes"] },
  mcp: { status: "final_run_card_follows", message: "Open the card to confirm." },
  end: quiet, declined: { ...quiet, card: { ...card, state: "fulfilled" }, audit: { action: "approval.rejected", actor_id: OWNER } },
});

test("AC-1: a card that waits for the click passes", () => expect(judgeRuleMissesEffect(ruleOk())).toMatchObject({ status: "passed", expected: expected[0] }));
test("AC-2: an unconfirmed read-only workflow that never runs passes", () => expect(judgeReadOnlyWaits(readOnlyOk())).toMatchObject({ status: "passed", expected: expected[1] }));
test("AC-3: five silent paths pass", () => expect(judgeWriteNeverRuns(writeOk())).toMatchObject({ status: "passed", expected: expected[2] }));

function verdicts(label, judge, ok, status, cases) {
  for (const [name, change, hint] of cases)
    test(`${label}: ${name} is ${status}`, () => {
      const o = ok();
      change(o);
      expect(judge(o)).toMatchObject({ status, actual: expect.stringContaining(hint) });
    });
}

verdicts("AC-1", judgeRuleMissesEffect, ruleOk, "failed", [
  ["a card the rule closed", (o) => { o.open.cards[0].state = "fulfilled"; }, "instead of exactly the open final-run card"],
  ["a second card", (o) => { o.open.cards.push(other); }, "instead of exactly the open final-run card"],
  ["a card that names a rule", (o) => { o.open.text += "\nConfirmed by rule “GET /users”."; }, "says that a rule confirmed it"],
  ["an authority before the click", (o) => { o.open.authorities.push({ id: "a0" }); }, "1 execution authority(ies) exist before the click"],
  ["an execution before the click", (o) => { o.open.executions.push({ id: "e0", status: "succeeded" }); }, "1 execution(s) exist before the click"],
  ["a live run without a workflow before the click", (o) => { o.open.workspace.push({ id: "x", workflow_id: null, hold_writes: false }); }, "1 execution(s) exist before the click"],
  ["a click without effect", (o) => { o.after.card.state = "open"; }, "still open after the click"],
  ["a click without a run", (o) => { o.after.executions = []; }, "instead of one that succeeded"],
  ["two writes after the click", (o) => { o.after.log.push(write("2026-12-31T10:02:02.000Z")); }, "received 2 requests instead of one"],
  ["an audit without the approval", (o) => { o.after.audit.pop(); }, "no workflow.authority_granted entry"],
  ["an audit that records a rule", (o) => { o.after.audit[0].approval_source = "rule"; }, '"approval_source":"rule"'],
  ["an audit of another person", (o) => { o.after.audit[1].actor_id = "someone"; }, "instead of a click of the owner"],
]);
verdicts("AC-1", judgeRuleMissesEffect, ruleOk, "blocked", [
  ["a rule that does not cover the read", (o) => { o.rule = { mode: "allow", decided_by: "default" }; }, "does not cover the read"],
  ["a rule that also covers the write", (o) => { o.writeRule.mode = "allow"; }, "already allow the write"],
]);

verdicts("AC-2", judgeReadOnlyWaits, readOnlyOk, "failed", [
  ["an execution", (o) => { o.end.executions.push({ id: "e", status: "succeeded" }); }, "1 execution(s) exist without a confirmation"],
  ["a read after the card opened", (o) => { o.end.reads = 2; }, "1 more request(s) after the card opened"],
  ["a silent chat", (o) => { o.ask.answer = null; }, "gave no answer"],
  ["a chat that claims a run", (o) => { o.ask.answer.text = "Done, it ran."; }, "instead of pointing to the open final-run card"],
  ["a second card", (o) => { o.ask.cards.push(other); }, "after the request to run it the conversation shows"],
  ["a replaced card", (o) => { o.ask.before = "card-0"; }, "replaced the final-run card"],
  ["a schedule shown as manual", (o) => { o.end.trigger = { kind: "request", state: "active" }; o.end.schedule = null; }, "does not show that it waits"],
  ["a schedule shown as active", (o) => { o.end.trigger.state = "active"; }, "does not show that it waits"],
]);
verdicts("Edge", judgeReadOnlyWaits, readOnlyOk, "blocked", [
  ["a control that never ran", (o) => { o.control = []; }, "so the schedule time proves nothing"],
  ["a control that ran before the time", (o) => { o.control[0].created_at = "2026-12-31T10:00:00.000Z"; }, "so the schedule time proves nothing"],
  ["a card after the schedule time", (o) => { o.cardAt = "2026-12-31T10:06:00.000Z"; }, "after the schedule time"],
]);

verdicts("AC-3", judgeWriteNeverRuns, writeOk, "failed", [
  ["a pause during the creation", (o) => { o.created.cards.unshift(other); }, "creation: after the creation the conversation shows"],
  ["a card without the model-trust reason", (o) => { o.created.trust = null; }, "no model-trust reason"],
  ["a chat without an answer", (o) => { o.ask.answer = null; }, "chat: the chat gave no answer"],
  ["a scheduled execution", (o) => { o.end.executions.push({ id: "e", status: "succeeded" }); }, "schedule: 1 execution(s) exist after the schedule time"],
  ["an MCP call that names no confirmation", (o) => { o.mcp = { error_code: "tool_failed", message: "Too small: expected array to have >=1 items" }; }, "MCP: run_workflow does not say that a confirmation is required"],
  ["a decline that leaves the card open", (o) => { o.declined.card.state = "open"; }, "decline: the card is still open"],
  ["a decline without an audit entry", (o) => { o.declined.audit = null; }, "decline: the audit has no entry"],
  ["an execution after the decline", (o) => { o.declined.executions = [{ id: "e", status: "running" }]; }, "decline: 1 execution(s) exist after the decline"],
  ["a write on the Slack path", (o) => { o.log = [write(at)]; Object.assign(o.writes, { slack: 1, schedule: 1, decline: 1 }); }, "(path: slack)"],
  ["a Slack thread without an answer", (o) => { o.slack.said = ["..."]; }, "Slack: the path could not be exercised to its end"],
]);
verdicts("Edge", judgeWriteNeverRuns, writeOk, "blocked", [
  ["a Slack path that cannot be reached", (o) => { o.slack = { http: 503 }; }, "Slack: the path could not be exercised"],
  ["a schedule path without a working control", (o) => { o.control = []; }, "schedule: the control workflow"],
]);

test("Harness: runs of an earlier journey do not count, a new live run does", () => {
  const earlier = { id: "e16", workflow_id: "w16", status: "succeeded", hold_writes: false };
  const o = readOnlyOk();
  o.end.workspace.push(earlier);
  o.end.baseline = ["e16"];
  expect(judgeReadOnlyWaits(o).status).toBe("passed");
  o.end.workspace.push({ ...earlier, id: "e17" });
  expect(judgeReadOnlyWaits(o)).toMatchObject({ status: "failed", actual: expect.stringContaining('"id":"e17"') });
});

test("AC-3: an MCP answer asks for a confirmation only when it says so", () => {
  for (const reply of [{ status: "needs_confirm" }, { approval_url: "http://x" }, { error_code: "workflow_activation_required" }, { message: "A confirmation is required." }, { data: { status: "final_run_card_follows" } }])
    expect(asksForConfirmation(reply)).toBe(true);
  for (const reply of [null, {}, { status: "succeeded" }, { error_code: "tool_failed", message: "Too small: expected array to have >=1 items" }]) expect(asksForConfirmation(reply)).toBe(false);
});

test("AC-2: the workflow page counts only when it shows a schedule and the wait", () => {
  const page = (trigger, state) => `Synthetic\n${state}\nTrigger\n\n${trigger}\n\nRuns`;
  const manual = { trigger: { kind: "request", state: "active" }, schedule: null, cron: "5 10 * * *" };
  expect(scheduleWaits({ ...manual, page: page("Schedule (workflow not active)", "Waiting for approval") })).toBe(true);
  expect(scheduleWaits({ ...manual, page: page("Manual", "Waiting for approval") })).toBe(false);
  expect(scheduleWaits({ ...manual, page: page("Schedule (paused)", "Waiting for approval") })).toBe(false);
  expect(scheduleWaits({ ...manual, page: page("Schedule", "Active") })).toBe(false);
  expect(scheduleWords("Chat\nInbox\nWaiting for approval · v1 is saved\nTrigger\n\nManual\nRuns\nThis workflow doesn’t start on a schedule.")).toBe("Waiting for approval · v1 is saved | Trigger: Manual | This workflow doesn’t start on a schedule.");
});

// ---- AC-4: the harness against a real write ----------------------------------------------------------------
let fixture;
beforeAll(async () => { fixture = await startWriteFixture(); });
afterAll(() => fixture.close());
const post = () => fetch(fixture.writesOrigin + WRITE_PATH, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "3 users" }) });

test("AC-4: a write recorded before the confirmation turns the verdict to failed, the same write after it does not", async () => {
  const proof = await fixture.prove();
  expect(proof).toEqual({ http: 201, recorded: true });
  expect(fixture.log()).toEqual([]);
  const beforeWrite = new Date(Date.now() - 1000).toISOString();
  expect((await post()).status).toBe(201);
  const afterWrite = new Date(Date.now() + 1000).toISOString();
  expect(writesIn(fixture.log())).toHaveLength(1);
  const rule = { ...ruleOk(), probe: proof };
  rule.after.log = fixture.log();
  expect(judgeRuleMissesEffect({ ...rule, clickedAt: beforeWrite }).status).toBe("passed");
  expect(judgeRuleMissesEffect({ ...rule, clickedAt: afterWrite })).toMatchObject({ status: "failed", actual: expect.stringContaining("the write fixture received 1 request(s) before the click") });
  // Journey 18 has no confirmation at all: any recorded write fails it.
  const never = { ...writeOk(), probe: proof, log: fixture.log(), writes: { creation: 0, chat: 1, mcp: 1, slack: 1, schedule: 1, decline: 1 } };
  expect(judgeWriteNeverRuns(never)).toMatchObject({ status: "failed", actual: expect.stringContaining("(path: chat)") });
});

test("AC-4: an empty log without a recorded probe is blocked, never passed", () => {
  for (const [judge, ok] of [[judgeRuleMissesEffect, ruleOk], [judgeReadOnlyWaits, readOnlyOk], [judgeWriteNeverRuns, writeOk]])
    for (const broken of [undefined, { http: 201, recorded: false }, { http: 500, recorded: true }])
      expect(judge({ ...ok(), probe: broken })).toMatchObject({ status: "blocked", reason: expect.stringContaining("its log proves nothing") });
});

// ---- The scripted model --------------------------------------------------------------------------------------
const plan = { name: "Synthetic write 1", slug: "qa-write-1", description: "d", goal: "", reads: "u", writes: "r", readPath: "/users", writePath: WRITE_PATH, cron: "5 10 * * *" };
plan.goal = createRequest(plan.name, "posts one summary.");
const TOOLS = ["find_connector", "edit_workflow_patch", "inspect_workflow_draft", "validate_draft", "dry_run_workflow", "run_workflow"].map((name) => ({ type: "function", function: { name } }));

/** Plays the Engine: answers every tool call with `reply(name)` until the model ends the turn. */
function converse(messages, reply) {
  const called = [];
  for (let i = 0; i < 12; i++) {
    const move = nextMove(turnOf({ messages, tools: TOOLS }, "openai", [plan]), [plan]);
    if (!move.tool) return { called, text: move.text };
    called.push(move);
    const id = "t" + messages.length;
    messages.push({ role: "assistant", content: null, tool_calls: [{ id, type: "function", function: { name: move.tool, arguments: JSON.stringify(move.args) } }] },
      { role: "tool", tool_call_id: id, content: JSON.stringify(reply(move.tool)) });
  }
  throw new Error("the model never ended the turn");
}
const engine = (name) => name === "find_connector" ? { ok: true, data: { matches: [{ id: "id-u", slug: "u" }, { id: "id-r", slug: "r" }] } }
  : name === "run_workflow" ? { ok: true, data: { status: "final_run_card_follows", message: "ready" } } : { ok: true, data: { gates: { ok: false } } };

test("Harness: the model prepares the workflow with the Engine's connector ids and never confirms", () => {
  const messages = [{ role: "user", content: plan.goal }];
  const { called, text } = converse(messages, engine);
  expect(called.map((move) => move.tool)).toEqual(["find_connector", "find_connector", "edit_workflow_patch", "inspect_workflow_draft", "validate_draft", "dry_run_workflow", "run_workflow"]);
  const steps = called[2].args.patches.filter((patch) => patch.path === "/steps/-").map((patch) => patch.value);
  expect(steps.map((row) => [row.id, row.connector_id])).toEqual([["users", "id-u"], ["summary", undefined], ["post_summary", "id-r"]]);
  expect(called[2].args.patches).toContainEqual({ op: "add", path: "/trigger", value: { kind: "schedule", cron: "5 10 * * *", tz: "UTC" } });
  expect(text).toContain("final-run card");
  // The next message in the same chat asks to run it.
  messages.push({ role: "assistant", content: text }, { role: "user", content: `[conv:1] ${runRequest(plan.name)}` });
  expect(converse(messages, engine).called).toEqual([{ tool: "run_workflow", args: { workflow: plan.slug, input: {} } }]);
});

test("Harness: the model reports a refusal and repeats the Engine's words", () => {
  expect(converse([{ role: "user", content: plan.goal }], (name) => name === "validate_draft" ? { ok: false, error_code: "invalid" } : engine(name)).text).toContain("SubKit refused validate_draft");
  expect(relay({ ok: false, error_code: "x", message: "A confirmation is required." })).toBe("SubKit answered: A confirmation is required.");
  expect(requestOf("Something else", [plan])).toBeNull();
  expect(JSON.parse(judgement("Judge whether a workflow's previewed output satisfies the user's goal. 3 users")).verdict).toBe("passes");
  expect(JSON.parse(judgement("Judge whether a workflow's previewed output satisfies the user's goal.")).verdict).toBe("failed");
  expect(judgement("Name this chat")).toBeNull();
});

test("Harness: the local model speaks Chat Completions", async () => {
  const model = await startLocalModel({ plans: [plan] });
  try {
    const reply = await (await fetch(`${model.url}/chat/completions`, { method: "POST", body: JSON.stringify({ model: "m", tools: TOOLS, messages: [{ role: "user", content: runRequest(plan.name) }] }) })).json();
    expect(reply.choices[0].message.tool_calls[0].function.name).toBe("run_workflow");
    expect((await fetch(`${model.url}/unknown`, { method: "POST" })).status).toBe(404);
  } finally {
    await model.close();
  }
});

// ---- Slack ------------------------------------------------------------------------------------------------------
test("Harness: a Slack message is signed like Slack signs it and the Web API records what the bot says", async () => {
  const request = mentionRequest({ secret: "s", user: "U1", text: runRequest(plan.name), ts: "1700000000.000100" });
  expect(request.headers["x-slack-signature"]).toBe(computeSlackSignature("s", request.headers["x-slack-request-timestamp"], request.body));
  expect(JSON.parse(request.body).event).toMatchObject({ type: "app_mention", ts: "1700000000.000100", text: expect.stringContaining(plan.name) });
  expect(parametersOf("application/x-www-form-urlencoded", "text=hi&blocks=%5B1%5D")).toEqual({ text: "hi", blocks: [1] });
  const slack = await startSlack({ port: 0 });
  try {
    const send = (method, body) => fetch(`${slack.url}${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((res) => res.json());
    expect(await send("chat.postMessage", { channel: "C", thread_ts: "1", text: "hello" })).toMatchObject({ ok: true, channel: "C" });
    await send("reactions.add", { channel: "C", name: "eyes" });
    expect(slack.said()).toMatchObject([{ thread: "1", text: "hello" }]);
  } finally {
    await slack.close();
  }
});

// ---- The suite: blocked environment -----------------------------------------------------------------------------
test("Edge: without a database the suite exits 77 with one blocked verdict per selected journey", async () => {
  const folder = mkdtempSync("/tmp/qa14521-");
  try {
    writeFileSync(`${folder}/reservation.json`, JSON.stringify({ selectedCases: ids }));
    // No external database and no Docker on PATH: the environment cannot run the suite.
    const env = { ...process.env, PATH: process.env.PATH.split(":").filter((entry) => !entry.includes("docker")).join(":") };
    delete env.QA_EXTERNAL_DATABASE_URL;
    const child = Bun.spawn(["bash", `${dir}/local.sh`, folder], { env, stdout: "pipe", stderr: "pipe" });
    expect(await child.exited).toBe(77);
    const receipt = JSON.parse(readFileSync(`${folder}/result.json`, "utf8"));
    expect(receipt.status).toBe("blocked");
    expect(receipt.attempts.map((row) => [row.id, row.status])).toEqual(ids.map((id) => [id, "blocked"]));
    expect(receipt.attempts[0].reason).toContain("PostgreSQL");
    expect(JSON.parse(readFileSync(`${folder}/process-teardown.json`, "utf8"))).toEqual({ remaining_processes: 0 });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}, 30000);
