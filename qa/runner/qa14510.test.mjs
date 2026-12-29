import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import {
  chipFilenames,
  composerLimitBytes,
  expected,
  ids,
  judgeFocus,
  judgeOversized,
  judgePrivateHandoff,
  judgeStaleSelection,
  sha256,
} from "../cockpit/qa14510/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const journey = (id) => catalog.journeys.find((row) => row.id === id);
const suiteName = "launcher-qa14510-cockpit";
const spec = readFileSync("features/QA-14510-automate-4-cockpit-journeys/spec.md", "utf8");

for (const [index, id] of ids.entries()) {
  test(`AC-${index + 1}/AC-5: ${id} runs in a catalog suite that --only selects`, () => {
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
    expect(spec).toContain(journey(id).action);
    expect(journey(id).source.path).toBe("qa/cockpit/qa14510/journey.mjs");
    // A journey that exposes a product defect names it.
    if (journey(id).status === "known-failing") expect(journey(id).reason?.length).toBeGreaterThan(40);
  });
}

test("AC-1..4: the four journeys share one browser launcher suite on the release pin", () => {
  const suite = catalog.suites[suiteName];
  expect(suite.kind).toBe("launcher");
  expect(suite.command).toEqual(["bash", "qa/cockpit/qa14510/local.sh"]);
  expect(suite.browser).toBe(true);
  expect(suite.cleanupReceipt).toBe(true);
  expect(suite.cases).toEqual(ids);
});

test("Rules: the harness carries no German text", () => {
  for (const file of ["cases.mjs", "journey.mjs", "local.sh", "README.md"])
    expect(germanTextLines(readFileSync(`qa/cockpit/qa14510/${file}`, "utf8"))).toEqual([]);
});

test("AC-4: the composer limit is 5 MiB and chips name their file", () => {
  expect(composerLimitBytes).toBe(5_242_880);
  expect(chipFilenames(["focus.txt · 62 B", "a · b.txt · 1 KB"])).toEqual(["focus.txt", "a"]);
  expect(sha256(Buffer.from("x"))).toBe("2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881");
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

const focusOk = () => ({
  focusBefore: false,
  chipsBefore: [],
  expectedSha256: "d1",
  staged: { http: 201, code: null, id: "p1", file: "f1", filename: "focus.txt", size: 62 },
  refresh: { http: 200 },
  focusAfter: true,
  chipsAfter: ["focus.txt · 62 B"],
  pending: ["p1"],
  download: { http: 200, bytes: 62, sha256: "d1" },
});

test("AC-1: a refocused chat that offers the staged file passes", () => {
  expect(judgeFocus(focusOk())).toMatchObject({ status: "passed", expected: expected[0] });
});

faults(judgeFocus, focusOk, [
  ["a chat tab that never lost the focus", (o) => { o.focusBefore = true; }, "kept the focus"],
  ["a composer that already showed a file", (o) => { o.chipsBefore = ["old.txt · 1 B"]; }, "already showed"],
  ["a refused stage", (o) => { o.staged.http = 413; o.staged.code = "too_large"; }, "answered HTTP 413 too_large"],
  ["a chat tab that does not get the focus back", (o) => { o.focusAfter = false; }, "did not get the focus back"],
  ["no composer read after the refocus", (o) => { o.refresh = null; }, "did not read the composer again"],
  ["a failed composer read", (o) => { o.refresh = { http: 500 }; }, "with HTTP 500"],
  ["a composer without the new chip", (o) => { o.chipsAfter = []; }, "offers []"],
  ["a composer with an extra chip", (o) => { o.chipsAfter.push("other.txt · 1 B"); }, "instead of"],
  ["an HTTP read without the pending id", (o) => { o.pending = []; }, "independent HTTP read"],
  ["a download that is refused", (o) => { o.download = { http: 403 }; }, "HTTP 403"],
  ["a download with other bytes", (o) => { o.download.sha256 = "d2"; }, "sha256"],
], "AC-1");

// ---- Journey 2 ----

const privateOk = () => ({
  expectedSha256: "d1",
  staged: { http: 201, code: null, id: "p1", file: "f1", filename: "private-handoff.txt", size: 70 },
  other: {
    cockpit: { http: 200, items: [] },
    chips: [],
    pending: [],
    remove: { http: 404, code: "not_found" },
    claim: { http: 404, code: "not_found" },
    attachments: [],
  },
  owner: {
    pendingAfterRefusals: ["p1"],
    chips: ["private-handoff.txt · 70 B"],
    claim: { http: 200, code: null },
    attachments: ["f1"],
    pendingAfterClaim: [],
    download: { http: 200, bytes: 70, sha256: "d1" },
  },
});

test("AC-2: a handoff that stays private and is claimed by its owner passes", () => {
  expect(judgePrivateHandoff(privateOk())).toMatchObject({ status: "passed", expected: expected[1] });
});

faults(judgePrivateHandoff, privateOk, [
  ["a refused stage", (o) => { o.staged.http = 500; }, "could not stage"],
  ["another Cockpit that cannot read its composer", (o) => { o.other.cockpit = null; }, "with HTTP undefined"],
  ["another Cockpit that receives the entry", (o) => { o.other.cockpit.items = ["p1"]; }, "received the pending items"],
  ["another Cockpit that shows the chip", (o) => { o.other.chips = ["private-handoff.txt · 70 B"]; }, "composer shows"],
  ["another member who reads the entry over HTTP", (o) => { o.other.pending = ["p1"]; }, "over HTTP"],
  ["another member who removes the entry", (o) => { o.other.remove = { http: 204, code: null }; }, "removal of the owner's entry answered HTTP 204"],
  ["another member who claims the entry", (o) => { o.other.claim = { http: 200, code: null }; }, "claim of the owner's entry answered HTTP 200"],
  ["another conversation that gains the file", (o) => { o.other.attachments = ["f1"]; }, "other member's conversation holds"],
  ["an owner whose entry disappeared", (o) => { o.owner.pendingAfterRefusals = []; }, "owner's composer lists []"],
  ["an owner Cockpit without the chip", (o) => { o.owner.chips = []; }, "fresh Cockpit session offers"],
  ["a refused owner claim", (o) => { o.owner.claim = { http: 404, code: "not_found" }; }, "owner's claim answered HTTP 404"],
  ["an owner conversation without the file", (o) => { o.owner.attachments = []; }, "owner's conversation holds"],
  ["an entry that stays after the claim", (o) => { o.owner.pendingAfterClaim = ["p1"]; }, "still lists"],
  ["a claimed file with other bytes", (o) => { o.owner.download.sha256 = "d2"; }, "sha256"],
], "AC-2");

// ---- Journey 3 ----

const staleOk = () => ({
  stale: { http: 201, id: "p1", file: "f1", filename: "stale-selection.txt" },
  live: { http: 201, id: "p2", file: "f2", filename: "still-waiting.txt" },
  removed: { http: 204, code: null },
  trayBefore: ["p2"],
  linksBefore: [],
  rejected: { http: 404, code: "not_found" },
  trayAfter: ["p2"],
  linksAfter: [],
  cockpitAfterRejection: { http: 200, attachments: [], chips: ["still-waiting.txt · 70 B"] },
  corrected: { http: 200, code: null, files: ["f2"] },
  correctedLinks: ["f2"],
  correctedPending: [],
  cockpitAfterCorrection: { http: 200, attachments: ["f2"], chips: [] },
});

test("AC-3: a stale selection refused without effect and a corrected claim of one file passes", () => {
  expect(judgeStaleSelection(staleOk())).toMatchObject({ status: "passed", expected: expected[2] });
});

faults(judgeStaleSelection, staleOk, [
  ["a removal that is refused", (o) => { o.removed = { http: 404, code: "not_found" }; }, "removing the stale entry answered HTTP 404"],
  ["a composer that still lists the removed entry", (o) => { o.trayBefore = ["p2", "p1"]; }, "instead of only the live entry"],
  ["a conversation with earlier attachments", (o) => { o.linksBefore = ["f9"]; }, "already holds"],
  ["a mixed claim that succeeds", (o) => { o.rejected = { http: 200, code: null }; }, "answered HTTP 200 instead of 404"],
  ["a mixed claim with another refusal", (o) => { o.rejected = { http: 422, code: "invalid" }; }, "422 invalid instead of 404"],
  ["a refused claim that takes the live entry", (o) => { o.trayAfter = []; }, "changed the composer"],
  ["a refused claim that attaches the live file", (o) => { o.linksAfter = ["f2"]; }, "attached"],
  ["a fresh session that cannot read the attachments", (o) => { o.cockpitAfterRejection.http = null; }, "with HTTP null"],
  ["a fresh session that reads an attachment", (o) => { o.cockpitAfterRejection.attachments = ["f2"]; }, "fresh Cockpit session reads"],
  ["a fresh composer without the live chip", (o) => { o.cockpitAfterRejection.chips = []; }, "fresh Cockpit composer offers"],
  ["a refused corrected claim", (o) => { o.corrected = { http: 404, code: "not_found", files: [] }; }, "corrected claim answered HTTP 404"],
  ["a corrected claim that answers two files", (o) => { o.corrected.files = ["f1", "f2"]; }, "corrected claim answered the files"],
  ["a conversation with two files", (o) => { o.correctedLinks = ["f1", "f2"]; }, "instead of exactly"],
  ["a composer that keeps the claimed entry", (o) => { o.correctedPending = ["p2"]; }, "still lists"],
  ["a reloaded Cockpit that cannot read the attachments", (o) => { o.cockpitAfterCorrection.http = 500; }, "reloaded Cockpit read"],
  ["a reloaded Cockpit without the attachment", (o) => { o.cockpitAfterCorrection.attachments = []; }, "reloaded Cockpit reads"],
  ["a reloaded composer that still offers the file", (o) => { o.cockpitAfterCorrection.chips = ["still-waiting.txt · 70 B"]; }, "still offers"],
], "AC-3");

// ---- Journey 4 ----

const oversizedOk = () => ({
  existing: { http: 201, id: "p1", file: "f1", filename: "keep-existing-handoff.txt" },
  before: { pending: ["p1"], files: ["f1"] },
  refused: { http: 413, code: "too_large", bytes: composerLimitBytes + 1 },
  afterRefusal: { pending: ["p1"], files: ["f1"] },
  expectedSha256: "d5",
  accepted: { http: 201, code: null, id: "p2", file: "f2", filename: "dispatch-5-mib.txt", size: composerLimitBytes },
  download: { http: 200, bytes: composerLimitBytes, sha256: "d5" },
  cockpit: { chips: ["dispatch-5-mib.txt · 5 MB", "keep-existing-handoff.txt · 80 B"] },
});

test("AC-4: a refused oversized upload and an accepted exact-limit upload pass", () => {
  expect(judgeOversized(oversizedOk())).toMatchObject({ status: "passed", expected: expected[3] });
});

faults(judgeOversized, oversizedOk, [
  ["a composer without the waiting file", (o) => { o.before.pending = []; o.afterRefusal.pending = []; }, "instead of the one pending file"],
  ["an oversized upload of the wrong size", (o) => { o.refused.bytes = composerLimitBytes; }, "bytes instead of"],
  ["an oversized upload that is accepted", (o) => { o.refused = { ...o.refused, http: 201, code: null }; }, "answered HTTP 201 instead of 413"],
  ["an oversized upload refused with another status", (o) => { o.refused = { ...o.refused, http: 400, code: "invalid" }; }, "400 invalid instead of 413"],
  ["a refusal that adds a composer entry", (o) => { o.afterRefusal.pending = ["p9", "p1"]; }, "changed the composer"],
  ["a refusal that stores a file", (o) => { o.afterRefusal.files = ["f1", "f9"]; }, 'changed the stored file ids by ["f9"]'],
  ["an exact-limit upload that is refused", (o) => { o.accepted = { http: 413, code: "too_large" }; }, "exactly 5 MiB answered HTTP 413 too_large"],
  ["an accepted file with another size", (o) => { o.accepted.size = composerLimitBytes - 1; }, "reports 5242879 bytes"],
  ["an accepted file with other bytes", (o) => { o.download.sha256 = "d6"; }, "instead of identical content"],
  ["an accepted file that is truncated", (o) => { o.download.bytes = 10; }, "instead of identical content"],
  ["a reopened tray without the accepted file", (o) => { o.cockpit.chips = ["keep-existing-handoff.txt · 80 B"]; }, "reopened Cockpit composer offers"],
  ["a reopened tray in the wrong order", (o) => { o.cockpit.chips.reverse(); }, "reopened Cockpit composer offers"],
], "AC-4");

// ---- The suite: blocked environment ----

test("Edge: without a database the suite exits 77 with one blocked verdict per selected journey", async () => {
  const dir = mkdtempSync("/tmp/qa14510-");
  try {
    writeFileSync(`${dir}/reservation.json`, JSON.stringify({ selectedCases: [ids[0], ids[3]] }));
    // No external database and no Docker on PATH: the environment cannot run the suite.
    const env = { ...process.env, PATH: process.env.PATH.split(":").filter((p) => !p.includes("docker")).join(":") };
    delete env.QA_EXTERNAL_DATABASE_URL;
    const child = Bun.spawn(["bash", "qa/cockpit/qa14510/local.sh", dir], { env, stdout: "pipe", stderr: "pipe" });
    expect(await child.exited).toBe(77);
    const receipt = JSON.parse(readFileSync(`${dir}/result.json`, "utf8"));
    expect(receipt.status).toBe("blocked");
    expect(receipt.attempts.map((row) => [row.id, row.status])).toEqual([[ids[0], "blocked"], [ids[3], "blocked"]]);
    expect(receipt.attempts[0].reason).toContain("PostgreSQL");
    expect(JSON.parse(readFileSync(`${dir}/process-teardown.json`, "utf8"))).toEqual({ remaining_processes: 0 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
