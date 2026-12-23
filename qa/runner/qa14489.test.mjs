import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import {
  expected,
  ids,
  judgeAuditLink,
  judgeBrandingDiscard,
  judgeInvitation,
  localDisplay,
  unicodeDraft,
} from "../cockpit/qa14489/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const [invitation, audit] = ids;
const journey = (id) => catalog.journeys.find((row) => row.id === id);
const suiteName = "launcher-qa14489-cockpit";
const spec = readFileSync("features/QA-14489-automate-3-cockpit-journeys/spec.md", "utf8");

for (const [index, id] of ids.entries()) {
  test(`AC-${index + 1}/AC-4: ${id} is automated in a catalog suite that --only selects`, () => {
    expect(journey(id)?.status).toBe("automated");
    expect(journey(id).suite).toBe(suiteName);
    const suite = catalog.suites[suiteName];
    expect(suite.cases).toContain(id);
    expect(suite.subjects).toContain("main");
    expect(selectedCases(catalog, suiteName, { kind: "main" }, [id])).toEqual([id]);
  });

  test(`Rules: ${id} journey text is English and keeps the spec's criterion`, () => {
    expect(germanTextLines(JSON.stringify(journey(id), null, 1))).toEqual([]);
    expect(journey(id).criteria).toEqual([expected[index]]);
    expect(journey(id).expected).toBe(expected[index]);
    expect(spec).toContain(expected[index]);
    expect(journey(id).source.path).toBe("qa/cockpit/qa14489/journey.mjs");
  });
}

test("AC-1..3: the three journeys share one launcher suite on the release pin", () => {
  const suite = catalog.suites[suiteName];
  expect(suite.kind).toBe("launcher");
  expect(suite.command).toEqual(["bash", "qa/cockpit/qa14489/local.sh"]);
  expect(suite.browser).toBe(true);
  expect(suite.cases).toEqual(ids);
});

test("Rules: the harness carries no German text", () => {
  for (const file of ["cases.mjs", "journey.mjs", "local.sh"])
    expect(germanTextLines(readFileSync(`qa/cockpit/qa14489/${file}`, "utf8"))).toEqual([]);
  expect(/[^\u0000-\u007f]/.test(unicodeDraft)).toBe(true);
});

// ---- Journey 1: the pure verdict ----

const memberId = "44444444-4444-4444-8444-444444444444";
const item = "workflow:55555555-5555-4555-8555-555555555555";
const invitationOk = () => ({
  saveHttp: 200,
  invitation: { sameOrigin: true, path: "/cockpit/invite", hasToken: true },
  invitedView: "cli",
  baseline: { id: item, reason: "version_awaiting_approval", waiting_on: null },
  before: {
    settings: { user_id: memberId, can_approve: true, invitation_state: "pending", updated_at: "t1" },
    attention: { id: item, reason: "version_awaiting_approval", waiting_on: null },
  },
  member: { id: memberId, role: "member", sameTenant: true },
  after: {
    settings: { user_id: memberId, can_approve: true, invitation_state: "member", updated_at: "t1" },
    attention: { id: item, waiting_on: { user_id: memberId } },
    delegateView: { id: item },
  },
  reopened: { http: 400, code: "invite_already_redeemed", view: "gone" },
  finalWaitingOn: memberId,
});

test("AC-1: a decision that stays with the administrator, then routes to the joined member, passes", () => {
  expect(judgeInvitation(invitationOk())).toMatchObject({ status: "passed", expected: expected[0] });
});

for (const [name, change, hint] of [
  ["a refused Setup save", (o) => { o.saveHttp = 409; }, "answered HTTP 409"],
  ["no invitation link", (o) => { o.invitation = { sameOrigin: false, path: "/", hasToken: false }; }, "no invitation link"],
  ["an unused link that is already gone", (o) => { o.invitedView = "gone"; }, "unused invitation link showed"],
  ["no pending decision", (o) => { o.baseline = null; }, "no pending decision"],
  ["an unused invitation that takes the decision", (o) => { o.before.attention.waiting_on = { user_id: memberId }; }, "while the invitation was unused the decision waited"],
  ["an unused invitation that replaces the decision", (o) => { o.before.attention.id = "workflow:other"; }, "instead of the same pending decision"],
  ["an invitation that is not pending", (o) => { o.before.settings.invitation_state = "member"; }, "setup showed invitation member"],
  ["a join that is not a Member", (o) => { o.member.role = "enduser"; }, "role enduser"],
  ["a join into another workspace", (o) => { o.member.sameTenant = false; }, "outside the workspace"],
  ["a preference that was saved again", (o) => { o.after.settings.updated_at = "t2"; }, "saved again"],
  ["a member who cannot approve", (o) => { o.after.settings.can_approve = false; }, "after the join the setup"],
  ["a decision that never routes to the member", (o) => { o.after.attention.waiting_on = null; }, "after the join the decision waits"],
  ["a new decision instead of the original", (o) => { o.after.attention.id = "workflow:other"; }, "same decision"],
  ["a member who does not see the decision", (o) => { o.after.delegateView = null; }, "new member does not see"],
  ["a consumed link that still opens", (o) => { o.reopened = { http: 200, code: null, view: "cli" }; }, "consumed link"],
  ["a consumed link that resets the routing", (o) => { o.finalWaitingOn = null; }, "after the consumed link"],
]) {
  test(`AC-1: ${name} fails`, () => {
    const o = invitationOk();
    change(o);
    expect(judgeInvitation(o)).toMatchObject({ status: "failed", actual: expect.stringContaining(hint) });
  });
}

// ---- Journey 2: the pure verdict ----

const range = { from: "2026-12-22T18:27:00.000Z", to: "2026-12-22T18:28:00.000Z" };
const outsideRange = { from: "2026-12-22T18:30:00.000Z", to: "2026-12-22T18:32:00.000Z" };
const targets = ["settings.changed", "schedule.created"];
const watched = (present) => Object.fromEntries(["workflow.created", ...targets].map((action) => [action, { response: present(action), visible: present(action) }]));
const decisions = (zone, extra = {}) => ({
  zone, http: 200, filterAddress: "/cockpit/audit?scope=decisions&from=x&to=y", selectedEntry: null, scope: "decisions",
  fromDisplay: localDisplay(range.from, zone), toDisplay: localDisplay(range.to, zone), from: range.from, to: range.to,
  actions: ["settings.changed", "schedule.created", "role.assigned"], eventIds: ["e1", "e2"],
  watched: watched((action) => action !== "workflow.created"), ...extra,
});
const auditRound = (origin, receiver) => ({
  origin, receiver, control: "workflow.created", targets, entry: { id: "e2", action: "schedule.created" }, range, outsideRange,
  individual: true,
  all: { ...decisions(origin), scope: "all", actions: [], eventIds: ["e0", "e1", "e2"], watched: watched(() => true) },
  before: decisions(origin), same: decisions(origin), across: decisions(receiver),
  explicit: decisions(receiver, { selectedEntry: "e2" }), detail: { http: 200, id: "e2", action: "schedule.created" },
  outside: { ...decisions(receiver), from: outsideRange.from, to: outsideRange.to, eventIds: [], watched: watched(() => false) },
});
const auditOk = () => ({ rounds: [auditRound("UTC", "Asia/Tokyo"), auditRound("Asia/Tokyo", "UTC")] });

test("AC-2: Tokyo shows the local time of the same UTC minute", () => {
  expect(localDisplay(range.from, "Asia/Tokyo")).toBe("12/23/2026, 03:27");
  expect(localDisplay(range.from, "UTC")).toBe("12/22/2026, 18:27");
});

test("AC-2: a link that keeps window, filter and event across UTC and Tokyo passes", () => {
  expect(judgeAuditLink(auditOk())).toMatchObject({ status: "passed", expected: expected[1] });
});

for (const [name, change, hint] of [
  ["no completed round", (o) => { o.rounds = []; }, "no round completed"],
  ["seeded events that HTTP cannot read", (o) => { o.rounds[0].individual = false; }, "read back individually"],
  ["an unfiltered range without the control", (o) => { o.rounds[0].all.watched["workflow.created"] = { response: false, visible: false }; }, "unfiltered range does not show workflow.created"],
  ["a reopened link that loses the Decisions scope", (o) => { o.rounds[0].across.scope = "all"; }, "the scope is all"],
  ["a reopened link that shows the control", (o) => { o.rounds[0].same.watched["workflow.created"] = { response: true, visible: true }; }, "shows the control"],
  ["a target event the timeline does not show", (o) => { o.rounds[0].across.watched["settings.changed"].visible = false; }, "does not show settings.changed"],
  ["Tokyo shifting the UTC boundaries", (o) => { o.rounds[0].across.from = "2026-12-22T09:27:00.000Z"; }, "the request used"],
  ["a local display that stays at UTC", (o) => { o.rounds[0].across.fromDisplay = localDisplay(range.from, "UTC"); }, "Asia/Tokyo shows"],
  ["a reopened link with other events", (o) => { o.rounds[1].same.eventIds = ["e1"]; }, "the events changed"],
  ["a reopened link with another filter address", (o) => { o.rounds[0].across.filterAddress = "/cockpit/audit"; }, "filter address changed"],
  ["a reopened link with other decision actions", (o) => { o.rounds[0].same.actions = ["settings.changed"]; }, "requested decision actions changed"],
  ["an event link that opens another event", (o) => { o.rounds[0].detail.id = "e1"; }, "event link opened"],
  ["an event link that loses the filtered events", (o) => { o.rounds[0].explicit.watched["schedule.created"].response = false; }, "lost the filtered events"],
  ["a later range that still shows the targets", (o) => { o.rounds[1].outside.watched["schedule.created"] = { response: true, visible: true }; }, "later range did not exclude"],
]) {
  test(`AC-2: ${name} fails`, () => {
    const o = auditOk();
    change(o);
    expect(judgeAuditLink(o)).toMatchObject({ status: "failed", actual: expect.stringContaining(hint) });
  });
}

// ---- Journey 3: the pure verdict ----

const brandingOk = () => ({
  draft: unicodeDraft,
  previewText: `Synthetic workspace\n${unicodeDraft}\nOverview`,
  baseline: { revision: 0, subtitle: null }, during: { revision: 0, subtitle: null },
  reopened: "", after: { revision: 0, subtitle: null }, browserWrites: [],
});

test("AC-3: a Unicode draft shown in the preview and abandoned without a write passes", () => {
  expect(judgeBrandingDiscard(brandingOk())).toMatchObject({ status: "passed", expected: expected[2] });
});

for (const [name, change, hint] of [
  ["a preview without the Unicode subtitle", (o) => { o.previewText = "Synthetic workspace\nCaf? cr?me"; }, "did not render"],
  ["a draft that is saved while editing", (o) => { o.during = { revision: 1, subtitle: unicodeDraft }; }, "during the draft"],
  ["a reloaded editor that keeps the draft", (o) => { o.reopened = unicodeDraft; }, "reloaded editor shows"],
  ["a saved revision after abandoning", (o) => { o.after = { revision: 1, subtitle: unicodeDraft }; }, "after abandoning"],
  ["a branding write by the Cockpit", (o) => { o.browserWrites = [{ method: "PUT", status: 200 }]; }, "PUT HTTP 200"],
]) {
  test(`AC-3: ${name} fails`, () => {
    const o = brandingOk();
    change(o);
    expect(judgeBrandingDiscard(o)).toMatchObject({ status: "failed", actual: expect.stringContaining(hint) });
  });
}

// ---- The suite: blocked environment ----

test("Edge: without a database the suite exits 77 with one blocked verdict per selected journey", async () => {
  const dir = mkdtempSync("/tmp/qa14489-");
  try {
    writeFileSync(`${dir}/reservation.json`, JSON.stringify({ selectedCases: [invitation, audit] }));
    // No external database and no Docker on PATH: the environment cannot run the suite.
    const env = { ...process.env, PATH: process.env.PATH.split(":").filter((p) => !p.includes("docker")).join(":") };
    delete env.QA_EXTERNAL_DATABASE_URL;
    const child = Bun.spawn(["bash", "qa/cockpit/qa14489/local.sh", dir], { env, stdout: "pipe", stderr: "pipe" });
    expect(await child.exited).toBe(77);
    const receipt = JSON.parse(readFileSync(`${dir}/result.json`, "utf8"));
    expect(receipt.status).toBe("blocked");
    expect(receipt.attempts.map((row) => [row.id, row.status])).toEqual([[invitation, "blocked"], [audit, "blocked"]]);
    expect(receipt.attempts[0].reason).toContain("PostgreSQL");
    expect(JSON.parse(readFileSync(`${dir}/process-teardown.json`, "utf8"))).toEqual({ remaining_processes: 0 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
