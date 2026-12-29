import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import {
  chipFilenames,
  expected,
  expiryToleranceMs,
  ids,
  judgeRemoveOne,
  judgeRestage,
  sha256,
  stagingWindowMs,
} from "../cockpit/qa14511/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const journey = (id) => catalog.journeys.find((row) => row.id === id);
const suiteName = "launcher-qa14511-cockpit";
const spec = readFileSync("features/QA-14511-automate-2-cockpit-journeys/spec.md", "utf8");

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
    expect(spec).toContain(journey(id).action);
    expect(spec).toContain(journey(id).persona);
    expect(spec).toContain(journey(id).channel);
    expect(journey(id).source.path).toBe("qa/cockpit/qa14511/journey.mjs");
    // A journey that exposes a product defect names it.
    if (journey(id).status === "known-failing") expect(journey(id).reason?.length).toBeGreaterThan(40);
  });
}

test("AC-1/AC-2: both journeys share one browser launcher suite on the release pin", () => {
  const suite = catalog.suites[suiteName];
  expect(suite.kind).toBe("launcher");
  expect(suite.command).toEqual(["bash", "qa/cockpit/qa14511/local.sh"]);
  expect(suite.browser).toBe(true);
  expect(suite.cleanupReceipt).toBe(true);
  expect(suite.cases).toEqual(ids);
});

test("Rules: the harness carries no German text", () => {
  for (const file of ["cases.mjs", "journey.mjs", "local.sh", "README.md"])
    expect(germanTextLines(readFileSync(`qa/cockpit/qa14511/${file}`, "utf8"))).toEqual([]);
});

test("AC-2: a file waits 24 hours and chips name their file", () => {
  expect(stagingWindowMs).toBe(86_400_000);
  expect(expiryToleranceMs).toBeLessThanOrEqual(5 * 60 * 1000);
  expect(chipFilenames(["keep.txt · 61 B", "a · b.txt · 1 KB"])).toEqual(["keep.txt", "a"]);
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

const removeOk = () => ({
  keep: { http: 201, code: null, id: "p1", file: "f1", filename: "keep.txt", size: 61 },
  discard: { http: 201, code: null, id: "p2", file: "f2", filename: "discard.txt", size: 64 },
  chipsBefore: ["discard.txt · 64 B", "keep.txt · 61 B"],
  removed: { http: 204, id: "p2" },
  chipsAfter: ["keep.txt · 61 B"],
  pending: ["p1"],
  files: ["f1", "f2"],
  expectedSha256: { keep: "d1", discard: "d2" },
  downloads: { keep: { http: 200, bytes: 61, sha256: "d1" }, discard: { http: 200, bytes: 64, sha256: "d2" } },
  cockpit: { chips: ["keep.txt · 61 B"] },
});

test("AC-1: removing one entry that keeps the other and both originals passes", () => {
  expect(judgeRemoveOne(removeOk())).toMatchObject({ status: "passed", expected: expected[0] });
});

test("AC-1: the composer order of the two chips is not part of the criterion", () => {
  const o = removeOk();
  o.chipsBefore.reverse();
  expect(judgeRemoveOne(o).status).toBe("passed");
});

faults(judgeRemoveOne, removeOk, [
  ["a refused stage", (o) => { o.discard.http = 409; o.discard.code = "composer_full"; }, "discard file answered HTTP 409 composer_full"],
  ["a composer that misses a staged file", (o) => { o.chipsBefore = ["keep.txt · 61 B"]; }, "instead of both staged files"],
  ["a click that sends no removal", (o) => { o.removed = null; }, "sent no removal"],
  ["a click that removes the other entry", (o) => { o.removed.id = "p1"; }, 'removed the entry "p1"'],
  ["a refused removal", (o) => { o.removed.http = 500; }, "answered HTTP 500"],
  ["a composer that still offers the removed file", (o) => { o.chipsAfter.push("discard.txt · 64 B"); }, "after the removal the composer offers"],
  ["a composer that dropped both files", (o) => { o.chipsAfter = []; }, "after the removal the composer offers []"],
  ["an HTTP read that lost the other entry", (o) => { o.pending = []; }, "independent HTTP read"],
  ["an HTTP read that still lists the removed entry", (o) => { o.pending = ["p2", "p1"]; }, "independent HTTP read"],
  ["a removal that deleted the removed original", (o) => { o.files = ["f1"]; }, 'removed original "discard.txt"'],
  ["a removal that deleted the other original", (o) => { o.files = ["f2"]; }, 'other original "keep.txt"'],
  ["a removed original that no longer downloads", (o) => { o.downloads.discard = { http: 404, code: "not_found" }; }, "downloaded with HTTP 404"],
  ["an other original with other bytes", (o) => { o.downloads.keep.sha256 = "d9"; }, "sha256"],
  ["a fresh session that offers both", (o) => { o.cockpit.chips.push("discard.txt · 64 B"); }, "fresh Cockpit session offers"],
  ["a fresh session that offers nothing", (o) => { o.cockpit.chips = []; }, "fresh Cockpit session offers []"],
], "AC-1");

// ---- Journey 2 ----

const t0 = Date.parse("2026-12-29T07:40:44.810Z");
const iso = (ms) => new Date(ms).toISOString();
const restageOk = () => ({
  original: { http: 201, code: null, id: "p1", file: "f1", filename: "reusable.txt", size: 65 },
  claimed: { http: 200, code: null, files: ["f1"] },
  pendingAfterClaim: [],
  first: { http: 201, code: null, id: "p2", file: "f1", expiresAt: iso(t0 + 7 + stagingWindowMs), sentAt: t0 },
  second: { http: 201, code: null, id: "p2", file: "f1", expiresAt: iso(t0 + 1529 + stagingWindowMs), sentAt: t0 + 1513 },
  pending: [{ id: "p2", file: "f1", expiresAt: iso(t0 + 1529 + stagingWindowMs) }],
  links: ["f1"],
  expectedSha256: "d1",
  download: { http: 200, bytes: 65, sha256: "d1" },
  cockpit: { chips: ["reusable.txt · 65 B"] },
});

test("AC-2: a restaged file that stays one entry with a later expiry passes", () => {
  expect(judgeRestage(restageOk())).toMatchObject({ status: "passed", expected: expected[1] });
});

test("AC-2: a renewal answered with 200 instead of 201 still passes", () => {
  const o = restageOk();
  o.second.http = 200;
  expect(judgeRestage(o).status).toBe("passed");
});

faults(judgeRestage, restageOk, [
  ["a refused first stage", (o) => { o.original.http = 413; }, "staging the file answered HTTP 413"],
  ["a refused claim", (o) => { o.claimed = { http: 404, code: "not_found", files: [] }; }, "claiming the file into the conversation answered HTTP 404"],
  ["a claim that attaches another file", (o) => { o.claimed.files = ["f9"]; }, "the claim attached"],
  ["a claim that leaves the entry waiting", (o) => { o.pendingAfterClaim = ["p1"]; }, "after the claim the composer still lists"],
  ["a refused restage of the claimed file", (o) => { o.first = { http: 404, code: "not_found" }; }, "first stage of the claimed file answered HTTP 404"],
  ["a restage that copies the file", (o) => { o.first.file = "f7"; }, 'answered the file "f7"'],
  ["a second stage that copies the file", (o) => { o.second.file = "f8"; }, 'second stage of the claimed file answered the file "f8"'],
  ["a second stage that creates a new entry", (o) => { o.second.id = "p3"; o.pending[0].id = "p3"; }, "instead of renewing"],
  ["a second stage that keeps the old expiry", (o) => { o.second.expiresAt = o.first.expiresAt; o.pending[0].expiresAt = o.first.expiresAt; }, "instead of extending it"],
  ["a second stage that shortens the expiry", (o) => { o.second.expiresAt = iso(t0); o.pending[0].expiresAt = iso(t0); }, "instead of extending it"],
  ["a renewal that is not 24 hours", (o) => { o.second.expiresAt = iso(t0 + 1529 + 3_600_000); o.pending[0].expiresAt = o.second.expiresAt; }, "is not 24 hours after the second stage"],
  ["a renewal without an expiry", (o) => { o.second.expiresAt = null; o.pending[0].expiresAt = null; }, "instead of extending it"],
  ["a duplicate pending entry", (o) => { o.pending.push({ id: "p3", file: "f1", expiresAt: o.first.expiresAt }); }, "2 pending entries"],
  ["a duplicate pending entry names the file twice", (o) => { o.pending.push({ id: "p3", file: "f1", expiresAt: o.first.expiresAt }); }, 'lists the file "f1" 2 times'],
  ["no pending entry", (o) => { o.pending = []; }, "0 pending entries"],
  ["an HTTP read of another entry", (o) => { o.pending[0].id = "p9"; }, 'lists the entry "p9"'],
  ["an HTTP read with the old expiry", (o) => { o.pending[0].expiresAt = o.first.expiresAt; }, "instead of the renewed"],
  ["a conversation that lost the file", (o) => { o.links = []; }, "the conversation holds []"],
  ["a conversation that gained a copy", (o) => { o.links = ["f1", "f7"]; }, "instead of exactly the claimed file"],
  ["a file with other bytes", (o) => { o.download.sha256 = "d9"; }, "sha256"],
  ["a fresh session with two chips", (o) => { o.cockpit.chips.push("reusable.txt · 65 B"); }, "instead of exactly one"],
  ["a fresh session without the chip", (o) => { o.cockpit.chips = []; }, "fresh Cockpit session offers []"],
], "AC-2");

// ---- The suite: blocked environment ----

test("Edge: without a database the suite exits 77 with one blocked verdict per selected journey", async () => {
  const dir = mkdtempSync("/tmp/qa14511-");
  try {
    writeFileSync(`${dir}/reservation.json`, JSON.stringify({ selectedCases: ids }));
    // No external database and no Docker on PATH: the environment cannot run the suite.
    const env = { ...process.env, PATH: process.env.PATH.split(":").filter((p) => !p.includes("docker")).join(":") };
    delete env.QA_EXTERNAL_DATABASE_URL;
    const child = Bun.spawn(["bash", "qa/cockpit/qa14511/local.sh", dir], { env, stdout: "pipe", stderr: "pipe" });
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
