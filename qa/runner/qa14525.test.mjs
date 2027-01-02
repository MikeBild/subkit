import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { expected, ids, judgeClipper, judgeRenewal, judgeRestore, judgeTaskRunChat, shownMinute } from "../cockpit/qa14525/cases.mjs";
import { nextMove, noteRequest } from "../cockpit/qa14525/notes.mjs";
import catalog from "../journeys/catalog.json";
import { selectedCases } from "./core/plan.ts";

const SUITE = "launcher-qa14525-cockpit";
const DIR = "qa/cockpit/qa14525";
const journey = (id) => catalog.journeys.find((row) => row.id === id);
const spec = readFileSync("features/QA-14525-automate-4-cockpit-journeys/spec.md", "utf8");

for (const [index, id] of ids.entries()) {
  test(`AC-${index + 1}/AC-5: ${id} runs in a catalog suite that --only selects`, () => {
    expect(["automated", "known-failing"]).toContain(journey(id)?.status);
    expect(journey(id).suite).toBe(SUITE);
    expect(selectedCases(catalog, SUITE, { kind: "main" }, [id])).toEqual([id]);
  });

  test(`Rules: ${id} journey text is English and keeps the spec's wording`, () => {
    expect(germanTextLines(JSON.stringify(journey(id), null, 1))).toEqual([]);
    expect(journey(id).criteria).toEqual([expected[index]]);
    for (const field of ["persona", "given", "action", "expected", "channel"]) expect(spec).toContain(journey(id)[field]);
    expect(journey(id).source.path).toBe(`${DIR}/journey.mjs`);
    if (journey(id).status === "known-failing") expect(journey(id).reason?.length).toBeGreaterThan(40);
  });
}

test("AC-1..4: the four journeys share one browser launcher suite on main with a cleanup receipt", () => {
  const suite = catalog.suites[SUITE];
  expect(suite.kind).toBe("launcher");
  expect(suite.command).toEqual(["bash", `${DIR}/local.sh`]);
  expect(suite.subjects).toContain("main");
  expect(suite.browser).toBe(true);
  expect(suite.cleanupReceipt).toBe(true);
  expect(suite.cases).toEqual(ids);
});

test("Rules: the harness carries no German text", () => {
  for (const file of ["cases.mjs", "journey.mjs", "notes.mjs", "local.sh", "README.md"])
    expect(germanTextLines(readFileSync(`${DIR}/${file}`, "utf8"))).toEqual([]);
});

/** Passes on the documented behaviour; each fault changes the observation and must fail with its own words. */
function verdicts(index, judge, ok, faults) {
  test(`AC-${index + 1}: ${ids[index]} passes when SubKit behaves as documented`, () => {
    expect(judge(ok())).toEqual({ status: "passed", expected: expected[index], observation: ok() });
  });
  for (const [name, change, actual] of faults)
    test(`AC-${index + 1}: ${name} fails`, () => {
      const o = ok();
      change(o);
      expect(judge(o)).toMatchObject({ status: "failed", expected: expected[index], actual: expect.stringContaining(actual) });
    });
}

// ---- Journey 1 ----
verdicts(0, judgeTaskRunChat, () => ({
  control: { id: "c1", title: "Ordinary" }, task: { id: "t1", name: "Tally" },
  run: { id: "r1", conversation: "c2", listed: "c2", readable: 200, title: "Tally" },
  listBefore: ["Ordinary"], opened: { path: "/cockpit/chat/c2", http: 200, task: "Tally" }, listAfter: ["Ordinary"],
}), [
  ["a run without a conversation", (o) => { o.run.conversation = null; }, "no conversation of its own"],
  ["a run in the ordinary conversation", (o) => { o.run.conversation = "c1"; }, "no conversation of its own"],
  ["another conversation on the run over HTTP", (o) => { o.run.listed = "c3"; }, 'the second key read conversation "c3"'],
  ["an unreadable run conversation", (o) => { o.run.readable = 404; }, "answered HTTP 404"],
  ["a missing ordinary conversation", (o) => { o.listBefore = []; }, "before opening the run the chat list misses"],
  ["the run conversation in the list", (o) => { o.listBefore = ["Tally", "Ordinary"]; }, "before opening the run the chat list shows more"],
  ["the run conversation under another title", (o) => { o.listBefore = ["Ordinary", "Untitled"]; }, "shows more than the ordinary"],
  ["the run conversation in the list after it was opened", (o) => { o.listAfter = ["Tally", "Ordinary"]; }, "after opening the run the chat list shows more"],
  ["a run conversation that took the ordinary title", (o) => { o.listAfter = ["Ordinary", "Ordinary"]; }, "more than once"],
  ["the Runs tab leading elsewhere", (o) => { o.opened.path = "/cockpit/chat/c1"; }, 'the Runs tab opened "/cockpit/chat/c1"'],
  ["an opened conversation the Cockpit cannot read", (o) => { o.opened.http = 404; }, "with HTTP 404"],
  ["an opened conversation of another task", (o) => { o.opened.task = "Other"; }, 'names the task "Other"'],
]);

// ---- Journey 2 ----
const CLICK = Date.parse("2027-01-02T13:35:44.435Z");
const at = (ms) => new Date(ms).toISOString();
const days = (n) => n * 24 * 60 * 60 * 1000;
const rule = (expires) => ({ id: "rule", state: "active", operation: "POST /notes", use_count: 0, expires_at: at(expires) });
verdicts(1, judgeRenewal, () => ({
  member: "m1", before: rule(CLICK - 6000 + days(90)), notesBefore: ["a", "a"], clickedAt: CLICK, answeredAt: CLICK + 90, http: 200,
  renewedId: "rule", rulesAfter: ["rule"], after: rule(CLICK + 80 + days(90)), reloaded: "Validity: until Apr 2, 2027, 1:35 PM",
  audit: [{ action: "tool_approval_rule.renewed", actor_id: "m1", resource_id: "rule" }], notesAfter: ["a", "a"],
}), [
  ["a refused renewal", (o) => { o.http = 403; }, "answered HTTP 403"],
  ["a rule that was not active", (o) => { o.before.state = "offered"; }, 'the rule was "offered"'],
  ["a renewal that keeps the expiry of saving", (o) => { o.after = structuredClone(o.before); }, "not 90 days after the renewal"],
  ["a renewal to 30 days", (o) => { o.after = rule(CLICK + 80 + days(30)); }, "not 90 days after the renewal"],
  ["a renewal that adds 90 days to the old expiry", (o) => { o.after = rule(CLICK - 6000 + days(180)); }, "not 90 days after the renewal"],
  ["a rule without an expiry", (o) => { o.after.expires_at = null; }, "not 90 days after the renewal"],
  ["another renewed rule", (o) => { o.renewedId = "other"; }, 'renewed rule "other"'],
  ["a new rule in place of the old one", (o) => { o.after = null; o.rulesAfter = ["new"]; }, "no longer saw the rule"],
  ["a second rule", (o) => { o.rulesAfter = ["rule", "new"]; }, 'the rules ["rule","new"]'],
  ["a revoked rule", (o) => { o.after.state = "revoked"; }, 'the rule was "revoked"'],
  ["a renewal that widens the rule", (o) => { o.after.operation = "POST /any"; }, "changed more than the expiry"],
  ["another expiry after the reload", (o) => { o.reloaded = "Validity: until Apr 1, 2027, 1:35 PM"; }, "after the reload"],
  ["an unreadable expiry after the reload", (o) => { o.reloaded = "Expired"; }, "after the reload"],
  ["a missing audit entry", (o) => { o.audit = []; }, "holds 0 renewals"],
  ["an audit entry of someone else", (o) => { o.audit[0].actor_id = "owner"; }, 'names "owner"'],
  ["a write during the renewal", (o) => { o.notesAfter = ["a", "a", "a"]; }, "wrote to the notes service"],
]);

test("AC-2: the date on the rules page is read to the minute in UTC", () => {
  expect(shownMinute("Validity: until Apr 2, 2027, 1:35 PM")).toBe(Date.parse("2027-04-02T13:35:00Z") / 60000);
  expect(shownMinute("Expired")).toBeNaN();
});

test("AC-2: the scripted model calls the connector once per request and confirms nothing", () => {
  const tools = [{ function: { name: "call_connector" } }, { function: { name: "confirm_tool_call" } }];
  const user = { role: "user", content: noteRequest("amber") };
  const call = { role: "assistant", tool_calls: [{ function: { name: "call_connector" } }] };
  const write = { tool: "call_connector", args: { connector_id: "n1", method: "POST", path: "/notes", body: { text: "amber" } } };
  const done = { text: "The notes turn is complete." };
  expect(nextMove({ messages: [user], tools }, "n1")).toEqual(write);
  expect(nextMove({ messages: [{ ...user, content: [{ type: "text", text: user.content }] }], tools }, "n1")).toEqual(write);
  expect(nextMove({ messages: [user, call, { role: "tool", content: "{}" }], tools }, "n1")).toEqual(done);
  expect(nextMove({ messages: [user, call, user], tools }, "n1")).toEqual(write);
  expect(nextMove({ messages: [user], tools: [] }, "n1")).toEqual(done);
  expect(nextMove({ messages: [{ role: "user", content: "Name this chat" }], tools }, "n1")).toEqual(done);
});

// ---- Journey 3 ----
const A = "http://127.0.0.1:1", B = "http://localhost:1";
const install = (address, differing = []) => ({ config: { engine_url: address }, files: 19, differing });
verdicts(2, judgeClipper, () => ({
  addresses: { primary: A, secondary: B }, staleFile: "manifest.json", archive: { http: 200, sha256: "s", released: "s" },
  first: install(A), stale: install(A, ["manifest.json"]), activeBeforeUpdate: "secondary", updated: install(A), fresh: install(B), explicit: install(A),
  final: { updated: install(A), fresh: install(B) }, activeAfter: "secondary",
  reached: [A, B, A].map((address) => ({ address, http: 200, cockpit: true })),
}), [
  ["an unreleased archive", (o) => { o.archive.sha256 = "x"; }, "differs from the release"],
  ["a missing archive", (o) => { o.archive.http = 404; }, "with HTTP 404"],
  ["a first installation without the profile's address", (o) => { o.first = install(B); }, "the first installation is configured"],
  ["an installation without a configuration", (o) => { o.first.config = null; }, "has no install configuration"],
  ["a credential in the configuration", (o) => { o.first.config.api_key = "k"; }, "the first installation is configured"],
  ["an update that takes the active profile", (o) => { o.updated = install(B); }, "the updated installation is configured"],
  ["an update that changes nothing", (o) => { o.updated = install(A, ["manifest.json"]); }, "the updated installation differs"],
  ["an installation that was never stale", (o) => { o.stale.differing = []; }, "was not stale"],
  ["a profile that did not switch", (o) => { o.activeBeforeUpdate = "primary"; }, "before the update the active profile"],
  ["a new installation on the old profile", (o) => { o.fresh = install(A); }, "the new installation is configured"],
  ["an ignored explicit address", (o) => { o.explicit = install(B); }, "the installation with an explicit address is configured"],
  ["a later install that changes the first one", (o) => { o.final.updated = install(B); }, "at the end the updated installation"],
  ["a later install that changes the second one", (o) => { o.final.fresh = install(A); }, "at the end the new installation"],
  ["an install that switches the profile", (o) => { o.activeAfter = "primary"; }, "at the end the active profile"],
  ["an address that does not answer", (o) => { o.reached[1].http = 503; }, "answered HTTP 503"],
  ["an address without the Cockpit", (o) => { o.reached[1].cockpit = false; }, "did not open the Cockpit"],
]);

// ---- Journey 4 ----
const two = () => [{ version: 2, current: true }, { version: 1, current: false }];
const three = () => [{ version: 3, current: true }, { version: 2, current: false }, { version: 1, current: false }];
const bytes = (sha256) => ({ http: 200, sha256 });
verdicts(3, judgeRestore, () => ({
  file: "f", sha256: { original: "one", replacement: "two" }, before: { versions: two(), content: bytes("two") },
  refused: { exit: 1, http: 409, code: "current_version" }, afterRefusal: { versions: two(), content: bytes("two") },
  restored: { exit: 0, id: "f" }, afterRestore: { versions: three(), content: bytes("one") }, cockpit: [3, 2, 1],
}), [
  ["a file without two versions", (o) => { o.before.versions.pop(); }, "before the restore the reader saw"],
  ["an accepted restore of the current version", (o) => { o.refused = { exit: 0, http: 200, code: null }; }, "the CLI restored the current version"],
  ["another status", (o) => { o.refused.http = 422; }, "answered HTTP 422"],
  ["another code", (o) => { o.refused.code = "conflict"; }, '"conflict" instead of 409 current_version'],
  ["history that grows on the refusal", (o) => { o.afterRefusal.versions = three(); }, "after the refusal the reader saw"],
  ["bytes that change on the refusal", (o) => { o.afterRefusal.content = bytes("one"); }, "after the refusal the reader downloaded"],
  ["a refused restore of the earlier version", (o) => { o.restored = { exit: 1, error: "no" }; }, "could not restore version 1"],
  ["a restore into another file", (o) => { o.restored.id = "g"; }, 'answered file "g"'],
  ["a restore that overwrites history", (o) => { o.afterRestore.versions = two(); }, "after restoring version 1 the reader saw"],
  ["a restore with other bytes", (o) => { o.afterRestore.content = bytes("two"); }, "after restoring version 1 the reader downloaded"],
  ["an unreadable restored file", (o) => { o.afterRestore.content.http = 403; }, "after restoring version 1 the reader downloaded"],
  ["a Cockpit history without the new version", (o) => { o.cockpit = [2, 1]; }, "the Cockpit lists the versions [2,1]"],
]);
