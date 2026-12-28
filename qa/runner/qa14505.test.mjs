import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import {
  chipFilenames,
  composerCapacity,
  expected,
  exposesCredit,
  ids,
  judgeAccessibleAttribution,
  judgeCapacityRecovery,
  judgeClaimSelected,
  judgeSignedOutLogin,
} from "../cockpit/qa14505/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const journey = (id) => catalog.journeys.find((row) => row.id === id);
const suiteName = "launcher-qa14505-cockpit";
const spec = readFileSync("features/QA-14505-automate-4-cockpit-journeys/spec.md", "utf8");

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
    expect(journey(id).source.path).toBe("qa/cockpit/qa14505/journey.mjs");
    // A journey that exposes a product defect names it.
    if (journey(id).status === "known-failing") expect(journey(id).reason?.length).toBeGreaterThan(40);
  });
}

test("AC-1..4: the four journeys share one browser launcher suite on the release pin", () => {
  const suite = catalog.suites[suiteName];
  expect(suite.kind).toBe("launcher");
  expect(suite.command).toEqual(["bash", "qa/cockpit/qa14505/local.sh"]);
  expect(suite.browser).toBe(true);
  expect(suite.cleanupReceipt).toBe(true);
  expect(suite.cases).toEqual(ids);
});

test("Rules: the harness carries no German text", () => {
  for (const file of ["cases.mjs", "journey.mjs", "local.sh", "README.md"])
    expect(germanTextLines(readFileSync(`qa/cockpit/qa14505/${file}`, "utf8"))).toEqual([]);
});

// ---- Journey 1: the pure verdict ----

const subtitle = "Synthetic branded entry";
const loginOk = () => ({
  subtitle,
  baseline: { title: "SubKit Cockpit", subkit: true, subtitle: false },
  save: { http: 200, code: null },
  persisted: { revision: 1, subtitle, palette: "teal" },
  login: { title: "SubKit Cockpit", subkit: true, subtitle: false },
  loginHtml: { title: "SubKit Cockpit", subtitle: false },
  cockpit: { subtitle: true, title: "Synthetic workspace" },
});

test("AC-1: a login that stays SubKit while the signed-in member sees the subtitle passes", () => {
  expect(judgeSignedOutLogin(loginOk())).toMatchObject({ status: "passed", expected: expected[0] });
});

for (const [name, change, hint] of [
  ["a refused save", (o) => { o.save = { http: 409, code: "conflict" }; }, "answered HTTP 409"],
  ["a save that does not persist", (o) => { o.persisted.subtitle = null; }, "independent HTTP read-back"],
  ["an unbranded login without a SubKit title", (o) => { o.baseline.title = "Cockpit"; o.login.title = "Cockpit"; }, "not a SubKit title"],
  ["a login title that takes the workspace name", (o) => { o.login.title = "Synthetic workspace"; }, "fresh login title"],
  ["a login without SubKit", (o) => { o.login.subkit = false; }, "no longer shows SubKit"],
  ["a login that shows the subtitle", (o) => { o.login.subtitle = true; }, "signed-out login shows"],
  ["login HTML with the subtitle", (o) => { o.loginHtml.subtitle = true; }, "login HTML served over HTTP contains"],
  ["a signed-in Cockpit without the subtitle", (o) => { o.cockpit.subtitle = false; }, "does not display the workspace subtitle"],
]) {
  test(`AC-1: ${name} fails`, () => {
    const o = loginOk();
    change(o);
    expect(judgeSignedOutLogin(o)).toMatchObject({ status: "failed", actual: expect.stringContaining(hint) });
  });
}

// ---- Journey 2: the pure verdict ----

const attributionOk = () => ({
  subtitle,
  palette: "indigo",
  save: { http: 200, code: null },
  persisted: { revision: 1, subtitle, palette: "indigo" },
  cockpit: {
    branding: { configured: true, revision: 1, subtitle, palette: "indigo" },
    credit: "- paragraph: powered by SubKit",
    tree: "- navigation:\n  - paragraph: powered by SubKit\n- main",
  },
});

test("AC-2: the credit is read from the accessibility tree, not from styling", () => {
  expect(exposesCredit("- paragraph: powered by\n    SubKit")).toBe(true);
  expect(exposesCredit("- img \"SubKit\"")).toBe(false);
  expect(exposesCredit(null)).toBe(false);
});

test("AC-2: a branded session whose accessibility tree exposes the credit passes", () => {
  expect(judgeAccessibleAttribution(attributionOk())).toMatchObject({ status: "passed", expected: expected[1] });
});

for (const [name, change, hint] of [
  ["a refused save", (o) => { o.save = { http: 403, code: "forbidden" }; }, "answered HTTP 403"],
  ["a palette that does not persist", (o) => { o.persisted.palette = "standard"; }, "HTTP read-back shows"],
  ["a session without branding", (o) => { o.cockpit.branding = null; }, "custom branding is not active"],
  ["a session with the default look", (o) => { o.cockpit.branding.configured = false; }, "custom branding is not active"],
  ["a session with an older revision", (o) => { o.cockpit.branding.revision = 0; }, "custom branding is not active"],
  ["an accessibility tree without the credit", (o) => { o.cockpit.tree = "- navigation\n- main"; }, "no \"powered by SubKit\" credit"],
]) {
  test(`AC-2: ${name} fails`, () => {
    const o = attributionOk();
    change(o);
    expect(judgeAccessibleAttribution(o)).toMatchObject({ status: "failed", actual: expect.stringContaining(hint) });
  });
}

// ---- Journey 3: the pure verdict ----

const row = (n) => ({ id: `p${n}`, file: `f${n}`, filename: `capacity-${String(n).padStart(2, "0")}.txt` });
const capacityOk = () => {
  const staged = Array.from({ length: composerCapacity }, (_, i) => row(i + 1));
  const full = [...staged].reverse();
  const files = staged.map((entry) => entry.file);
  const remaining = full.filter((entry) => entry.id !== "p1");
  const retry = { http: 201, code: null, id: "p11", file: "f11", filename: "capacity-11.txt" };
  const afterRetry = [{ id: "p11", file: "f11", filename: "capacity-11.txt" }, ...remaining];
  return {
    staged, full, filesBefore: files,
    refused: { http: 409, code: "composer_full" }, afterRefusal: structuredClone(full), filesAfterRefusal: [...files].reverse(),
    uiFull: full.map((entry) => `${entry.filename} · 44 B`),
    removed: { id: "p1", filename: "capacity-01.txt", http: 204 }, afterRemoval: remaining,
    retry, afterRetry, uiAfterRetry: afterRetry.map((entry) => `${entry.filename} · 44 B`),
  };
};

test("AC-3: chip labels name the file before the size", () => {
  expect(chipFilenames(["a · b.txt · 1 KB"])).toEqual(["a"]);
  expect(chipFilenames(["capacity-11.txt · 44 B"])).toEqual(["capacity-11.txt"]);
});

test("AC-3: a refusal without change followed by a recovered composer passes", () => {
  expect(judgeCapacityRecovery(capacityOk())).toMatchObject({ status: "passed", expected: expected[2] });
});

for (const [name, change, hint] of [
  ["fewer than ten staged files", (o) => { o.staged.pop(); }, "of ten files could be staged"],
  ["a full composer in staging order", (o) => { o.full.reverse(); o.afterRefusal = structuredClone(o.full); }, "newest first"],
  ["an eleventh file that is accepted", (o) => { o.refused = { http: 201, code: null }; }, "instead of 409 composer_full"],
  ["a refusal with another code", (o) => { o.refused.code = "conflict"; }, "instead of 409 composer_full"],
  ["a refusal that drops an entry", (o) => { o.afterRefusal.pop(); }, "after the refused eleventh file the composer changed"],
  ["a refusal that still stores the file", (o) => { o.filesAfterRefusal.push("f11"); }, "changed the file inventory by [\"f11\"]"],
  ["a Cockpit that shows other files", (o) => { o.uiFull.pop(); }, "the Cockpit composer shows"],
  ["a Cockpit removal that fails", (o) => { o.removed.http = 500; }, "answered HTTP 500"],
  ["a removal that takes two entries", (o) => { o.afterRemoval.pop(); }, "instead of the other nine"],
  ["a retry that is refused again", (o) => { o.retry = { http: 409, code: "composer_full" }; }, "repeated eleventh file answered HTTP 409"],
  ["a retry at the end of the list", (o) => { o.afterRetry.push(o.afterRetry.shift()); }, "new file first"],
  ["a reloaded Cockpit without the new file", (o) => { o.uiAfterRetry.shift(); }, "reloaded Cockpit composer shows"],
]) {
  test(`AC-3: ${name} fails`, () => {
    const o = capacityOk();
    change(o);
    expect(judgeCapacityRecovery(o)).toMatchObject({ status: "failed", actual: expect.stringContaining(hint) });
  });
}

// ---- Journey 4: the pure verdict ----

const claimOk = () => {
  const staged = [
    { id: "p1", file: "f1", filename: "claim-first.txt" },
    { id: "p2", file: "f2", filename: "leave-pending.txt" },
    { id: "p3", file: "f3", filename: "claim-last.txt" },
  ];
  return {
    staged, selected: [staged[0], staged[2]], before: [],
    claim: { http: 200, code: null, files: ["f3", "f1"] },
    attachments: ["f1", "f3"], pending: [{ id: "p2", file: "f2" }],
    cockpit: { http: 200, attachments: ["f3", "f1"], chips: ["leave-pending.txt · 40 B"] },
  };
};

test("AC-4: a claim that moves exactly the two selected files passes", () => {
  expect(judgeClaimSelected(claimOk())).toMatchObject({ status: "passed", expected: expected[3] });
});

for (const [name, change, hint] of [
  ["a conversation with earlier attachments", (o) => { o.before = ["f9"]; }, "already had attachments"],
  ["a refused claim", (o) => { o.claim = { http: 404, code: "not_found", files: [] }; }, "answered HTTP 404"],
  ["a claim that answers all three files", (o) => { o.claim.files.push("f2"); }, "the claim answered the files"],
  ["a conversation that takes the third file too", (o) => { o.attachments.push("f2"); }, "instead of exactly the selected files"],
  ["a conversation missing a selected file", (o) => { o.attachments.pop(); }, "instead of exactly the selected files"],
  ["a composer that loses the third file", (o) => { o.pending = []; }, "instead of only the third file"],
  ["a composer that keeps a claimed file", (o) => { o.pending.push({ id: "p1", file: "f1" }); }, "instead of only the third file"],
  ["a fresh session that cannot read the attachments", (o) => { o.cockpit.http = 500; }, "with HTTP 500"],
  ["a fresh session that reads other attachments", (o) => { o.cockpit.attachments = ["f1"]; }, "fresh Cockpit session reads"],
  ["a fresh composer without the third file", (o) => { o.cockpit.chips = []; }, "fresh Cockpit composer shows"],
  ["a fresh composer that still offers a claimed file", (o) => { o.cockpit.chips.push("claim-first.txt · 38 B"); }, "fresh Cockpit composer shows"],
]) {
  test(`AC-4: ${name} fails`, () => {
    const o = claimOk();
    change(o);
    expect(judgeClaimSelected(o)).toMatchObject({ status: "failed", actual: expect.stringContaining(hint) });
  });
}

// ---- The suite: blocked environment ----

test("Edge: without a database the suite exits 77 with one blocked verdict per selected journey", async () => {
  const dir = mkdtempSync("/tmp/qa14505-");
  try {
    writeFileSync(`${dir}/reservation.json`, JSON.stringify({ selectedCases: [ids[0], ids[3]] }));
    // No external database and no Docker on PATH: the environment cannot run the suite.
    const env = { ...process.env, PATH: process.env.PATH.split(":").filter((p) => !p.includes("docker")).join(":") };
    delete env.QA_EXTERNAL_DATABASE_URL;
    const child = Bun.spawn(["bash", "qa/cockpit/qa14505/local.sh", dir], { env, stdout: "pipe", stderr: "pipe" });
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
