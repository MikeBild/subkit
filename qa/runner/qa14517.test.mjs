import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { expected, ids, judgeDeleteSelected, judgeOwnThreadSearch } from "../cockpit/qa14517/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const journey = (id) => catalog.journeys.find((row) => row.id === id);
const suiteName = "launcher-qa14517-cockpit";
const spec = readFileSync("features/QA-14517-automate-2-cockpit-journeys/spec.md", "utf8");

for (const [index, id] of ids.entries()) {
  test(`AC-${index + 1}/AC-3: ${id} runs in a catalog suite that --only selects`, () => {
    expect(["automated", "known-failing"]).toContain(journey(id)?.status);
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
    for (const field of ["persona", "given", "action", "channel"]) expect(spec).toContain(journey(id)[field]);
    expect(journey(id).source.path).toBe("qa/cockpit/qa14517/journey.mjs");
    // A journey that exposes a product defect names it.
    if (journey(id).status === "known-failing") expect(journey(id).reason?.length).toBeGreaterThan(40);
  });
}

test("AC-1/AC-2: both journeys share one browser launcher suite on the release pin", () => {
  const suite = catalog.suites[suiteName];
  expect(suite.kind).toBe("launcher");
  expect(suite.command).toEqual(["bash", "qa/cockpit/qa14517/local.sh"]);
  expect(suite.browser).toBe(true);
  expect(suite.cleanupReceipt).toBe(true);
  expect(suite.cases).toEqual(ids);
});

test("Rules: the harness carries no German text", () => {
  for (const file of ["cases.mjs", "journey.mjs", "local.sh", "README.md"])
    expect(germanTextLines(readFileSync(`qa/cockpit/qa14517/${file}`, "utf8"))).toEqual([]);
});

/** Runs `judge` on a passing observation after `change` and expects a fault containing `hint`. */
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

const turn = (prefix) => [
  { id: prefix + "-u", role: "user", text: "Please acknowledge " + prefix },
  { id: prefix + "-a", role: "assistant", text: "Acknowledged " + prefix },
];
const deleteOk = () => ({
  target: { id: "t1", title: "Dispatch handoff 1 draft", messages: turn("draft") },
  sibling: { id: "s1", title: "Dispatch handoff 1 final", messages: turn("final") },
  cockpitBefore: ["Dispatch handoff 1 final", "Dispatch handoff 1 draft"],
  dialog: "Delete conversation? Dispatch handoff 1 draft and its messages are removed. Cancel Delete",
  deleted: { http: 200, id: "t1" },
  cockpitAfter: ["Dispatch handoff 1 final"],
  direct: { http: 404, code: "not_found" },
  listed: ["s1"],
  siblingAfter: { http: 200, title: "Dispatch handoff 1 final", messages: turn("final") },
  fresh: { titles: ["Dispatch handoff 1 final"], target: { read: { http: 404, code: "not_found" }, shown: false }, sibling: { shown: true } },
});

test("AC-1: deleting exactly the selected chat and keeping its sibling passes", () => {
  expect(judgeDeleteSelected(deleteOk())).toMatchObject({ status: "passed", expected: expected[0] });
});

test("AC-1: a 204 deletion and a fresh session without its own read of the deleted chat pass", () => {
  const o = deleteOk();
  o.deleted.http = 204;
  o.fresh.target.read = null;
  expect(judgeDeleteSelected(o).status).toBe("passed");
});

faults(judgeDeleteSelected, deleteOk, [
  ["two chats that are one", (o) => { o.sibling.id = "t1"; }, "did not create two separate chats"],
  ["a chat without an answer", (o) => { o.target.messages = o.target.messages.slice(0, 1); }, "holds no saved turn with an answer"],
  ["a list without the sibling before the deletion", (o) => { o.cockpitBefore = ["Dispatch handoff 1 draft"]; }, "before the deletion the Cockpit lists"],
  ["a dialog for another chat", (o) => { o.dialog = "Delete conversation? Dispatch handoff 1 final"; }, "does not name the selected chat"],
  ["a dialog that names the sibling too", (o) => { o.dialog += " Dispatch handoff 1 final"; }, "names the other chat"],
  ["a confirmation without a deletion", (o) => { o.deleted = null; }, "sent no deletion"],
  ["a deletion of the sibling", (o) => { o.deleted.id = "s1"; }, 'deleted the chat "s1"'],
  ["a refused deletion", (o) => { o.deleted.http = 500; }, "deletion answered HTTP 500"],
  ["a list that still shows the deleted chat", (o) => { o.cockpitAfter.push("Dispatch handoff 1 draft"); }, "after the deletion the Cockpit still lists"],
  ["a list that dropped the sibling", (o) => { o.cockpitAfter = []; }, "no longer lists the other chat"],
  ["a deleted chat that is still retrievable", (o) => { o.direct = { http: 200 }; }, "the independent HTTP read of the deleted chat answered HTTP 200"],
  ["an HTTP list with the deleted chat", (o) => { o.listed.push("t1"); }, "still contains the deleted chat"],
  ["an HTTP list without the sibling", (o) => { o.listed = []; }, "no longer contains the other chat"],
  ["a sibling that is gone", (o) => { o.siblingAfter = { http: 404, code: "not_found" }; }, "read of the other chat answered HTTP 404"],
  ["a sibling that lost a message", (o) => { o.siblingAfter.messages.pop(); }, "history changed"],
  ["a sibling with new message ids", (o) => { o.siblingAfter.messages[0].id = "x"; }, "history changed"],
  ["a sibling with a new title", (o) => { o.siblingAfter.title = "Untitled"; }, "title changed"],
  ["a fresh session that lists the deleted chat", (o) => { o.fresh.titles.push("Dispatch handoff 1 draft"); }, "a fresh Cockpit session still lists"],
  ["a fresh session without the sibling", (o) => { o.fresh.titles = []; }, "does not list the other chat"],
  ["a fresh session that shows the deleted history", (o) => { o.fresh.target.shown = true; }, "still shows the deleted chat"],
  ["a fresh session that retrieves the deleted chat", (o) => { o.fresh.target.read = { http: 200 }; }, "still retrieved the deleted chat"],
  ["a fresh session that does not show the sibling", (o) => { o.fresh.sibling.shown = false; }, "does not show the other chat's history"],
], "AC-1");

// ---- Journey 2 ----

const title = "Shared dispatch label r1";
const row = (alias, own, peer) => ({
  alias,
  own: { id: own, title, messages: turn(alias) },
  peer,
  cockpit: { search: { http: 200, q: title, ids: [own] }, titles: [title], opened: own, ownShown: true, peerShown: false },
  http: { mine: [own], all: [own], reopened: { http: 200, title, messages: turn(alias) }, peer: { http: 404, code: "not_found" } },
});
const searchOk = () => ({ title, members: [row("alice", "a1", "b1"), row("bob", "b1", "a1")] });

test("AC-2: each member finding exactly their own thread passes", () => {
  expect(judgeOwnThreadSearch(searchOk())).toMatchObject({ status: "passed", expected: expected[1] });
});

faults(judgeOwnThreadSearch, searchOk, [
  ["one member only", (o) => { o.members.pop(); }, "observed 1 members"],
  ["one thread for both", (o) => { o.members[1].own.id = "a1"; }, "do not own separate threads"],
  ["a thread without the shared title", (o) => { o.members[1].own.title = "Other"; }, "bob's thread is titled"],
  ["a thread without an answer", (o) => { o.members[0].own.messages = []; }, "alice's thread holds no saved turn"],
  ["a Cockpit without a search", (o) => { o.members[0].cockpit.search = null; }, "alice's Cockpit sent no search"],
  ["a refused Cockpit search", (o) => { o.members[0].cockpit.search.http = 500; }, "alice's Cockpit search answered HTTP 500"],
  ["a Cockpit search with the peer's thread", (o) => { o.members[1].cockpit.search.ids = ["b1", "a1"]; }, "bob's Cockpit search returned"],
  ["a Cockpit search with only the peer's thread", (o) => { o.members[0].cockpit.search.ids = ["b1"]; }, "alice's Cockpit search returned"],
  ["a Cockpit list with two results", (o) => { o.members[0].cockpit.titles.push(title); }, "alice's Cockpit list shows"],
  ["a Cockpit list with the near title", (o) => { o.members[0].cockpit.titles.push("Shared dispatch notes r1"); }, "alice's Cockpit list shows"],
  ["a reopened peer thread", (o) => { o.members[0].cockpit.opened = "b1"; }, "alice's Cockpit opened"],
  ["a reopened thread without the own message", (o) => { o.members[1].cockpit.ownShown = false; }, "does not show their own message"],
  ["a reopened thread with the peer's message", (o) => { o.members[1].cockpit.peerShown = true; }, "shows the peer's message"],
  ["an owner=me search with the peer's thread", (o) => { o.members[0].http.mine = ["a1", "b1"]; }, "independent personal search (owner=me)"],
  ["an owner=me search without a result", (o) => { o.members[1].http.mine = []; }, "bob's independent personal search (owner=me) returned []"],
  ["an unfiltered search with the peer's thread", (o) => { o.members[1].http.all = ["b1", "a1"]; }, "search without an owner filter"],
  ["a thread that cannot be reopened", (o) => { o.members[0].http.reopened = { http: 404, code: "not_found" }; }, "read of their own thread answered HTTP 404"],
  ["a reopened thread with other message ids", (o) => { o.members[0].http.reopened.messages[1].id = "x"; }, "history changed"],
  ["a readable peer thread", (o) => { o.members[1].http.peer = { http: 200 }; }, "read of the peer's thread answered HTTP 200"],
], "AC-2");

// ---- The suite: blocked environment ----

test("Edge: without a database the suite exits 77 with one blocked verdict per selected journey", async () => {
  const dir = mkdtempSync("/tmp/qa14517-");
  try {
    writeFileSync(`${dir}/reservation.json`, JSON.stringify({ selectedCases: ids }));
    // No external database and no Docker on PATH: the environment cannot run the suite.
    const env = { ...process.env, PATH: process.env.PATH.split(":").filter((p) => !p.includes("docker")).join(":") };
    delete env.QA_EXTERNAL_DATABASE_URL;
    const child = Bun.spawn(["bash", "qa/cockpit/qa14517/local.sh", dir], { env, stdout: "pipe", stderr: "pipe" });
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
