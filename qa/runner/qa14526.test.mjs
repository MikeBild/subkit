import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { cliLogoRequests, expected, ids, judgeActivatedSetting, judgeStaleLogo } from "../cockpit/qa14526/cases.mjs";
import catalog from "../journeys/catalog.json";
import { selectedCases } from "./core/plan.ts";

const suiteName = "launcher-qa14526-cockpit";
const journey = (id) => catalog.journeys.find((row) => row.id === id);
const spec = readFileSync("features/QA-14526-automate-2-cockpit-journeys/spec.md", "utf8");

for (const [index, id] of ids.entries()) {
  test(`AC-${index + 1}/AC-3: ${id} runs in a catalog suite that --only selects`, () => {
    expect(["automated", "known-failing"]).toContain(journey(id)?.status);
    expect(journey(id).suite).toBe(suiteName);
    expect(selectedCases(catalog, suiteName, { kind: "main" }, [id])).toEqual([id]);
    // A journey that exposes a product defect names it.
    if (journey(id).status === "known-failing") expect(journey(id).reason?.length).toBeGreaterThan(40);
    else expect(journey(id).reason).toBeUndefined();
  });

  test(`Rules: ${id} is in English and keeps the spec's criterion`, () => {
    expect(germanTextLines(JSON.stringify(journey(id), null, 1))).toEqual([]);
    expect(journey(id).criteria).toEqual([expected[index]]);
    expect(journey(id).expected).toBe(expected[index]);
    expect(spec).toContain(expected[index]);
    expect(journey(id).source.path).toBe("qa/cockpit/qa14526/journey.mjs");
  });
}

test("AC-1/AC-2: both journeys share one browser launcher suite", () => {
  expect(catalog.suites[suiteName]).toMatchObject({
    kind: "launcher", command: ["bash", "qa/cockpit/qa14526/local.sh"], browser: true, cleanupReceipt: true, cases: ids,
  });
});

test("Rules: the harness carries no German text", () => {
  for (const file of ["cases.mjs", "journey.mjs", "local.sh", "README.md"])
    expect(germanTextLines(readFileSync(`qa/cockpit/qa14526/${file}`, "utf8"))).toEqual([]);
});

// ---- Journey 1 ----

const png = (sha256) => ({ sha256, png: true, width: 512, height: 128 });
const logoOk = () => ({
  revisions: { obsolete: 1, current: 2 },
  originalHttp: { status: 200, ...png("old") },
  originalCli: { exit: 0 },
  before: png("old"),
  obsoleteCli: { exit: 1 },
  afterObsolete: png("old"),
  obsoleteHttp: { status: 404 },
  currentHttp: { status: 200, ...png("new") },
  currentCli: { exit: 0 },
  currentLocal: png("new"),
  cliStatuses: [200, 404, 200],
  cockpit: { revision: 2, sha256: "new", visible: true },
});

test("AC-1: a refused obsolete revision that keeps the file passes", () => {
  expect(judgeStaleLogo(logoOk())).toMatchObject({ status: "passed", expected: expected[0] });
});

for (const [name, change, hint] of [
  ["a first export that differs from the member's download", (o) => { o.before.sha256 = "other"; }, "first CLI export"],
  ["a first export that fails", (o) => { o.originalCli.exit = 1; }, "first CLI export"],
  ["a second logo without a new revision", (o) => { o.revisions.current = 1; }, "no new revision"],
  ["an obsolete revision served over HTTP", (o) => { o.obsoleteHttp.status = 200; }, "member's read of the obsolete revision answered HTTP 200"],
  ["an obsolete revision served to the CLI", (o) => { o.cliStatuses = [200, 200, 200]; }, "CLI requests answered"],
  ["a CLI that reports success for the obsolete revision", (o) => { o.obsoleteCli.exit = 0; }, "exited 0"],
  ["an overwritten destination", (o) => { o.afterObsolete = png("error-body"); }, "changed the existing file"],
  ["a removed destination", (o) => { o.afterObsolete = null; }, "changed the existing file"],
  ["a current revision that HTTP refuses", (o) => { o.currentHttp.status = 404; }, "current revision answered HTTP 404"],
  ["a current logo that is not a PNG", (o) => { o.currentHttp.png = false; }, "normalized PNG"],
  ["a current logo above the documented edge", (o) => { o.currentHttp.width = 1024; }, "normalized PNG"],
  ["a current revision with the old bytes", (o) => { o.currentHttp.sha256 = "old"; o.currentLocal.sha256 = "old"; }, "still the obsolete logo"],
  ["a current export that fails", (o) => { o.currentCli.exit = 1; }, "current export exited 1"],
  ["a current export with other bytes", (o) => { o.currentLocal.sha256 = "other"; }, "instead of the member's download"],
  ["a Cockpit on the obsolete logo", (o) => { o.cockpit = { revision: 1, sha256: "old", visible: true }; }, "Cockpit"],
  ["a Cockpit without a visible logo", (o) => { o.cockpit.visible = false; }, "Cockpit"],
]) {
  test(`AC-1: ${name} fails`, () => {
    const o = logoOk();
    change(o);
    expect(judgeStaleLogo(o)).toMatchObject({ status: "failed", actual: expect.stringContaining(hint) });
  });
}

test("AC-1: only the CLI's completed logo requests of this journey count", () => {
  const line = (row) => JSON.stringify({ module: "http", action: "request.completed", method: "GET",
    path: "/v1/tenant/branding/logo", ts: "2027-01-02T10:00:01.000Z", trace_id: "cli-1", status: 200, ...row });
  const log = [
    "Engine banner", line({ ts: "2027-01-02T09:59:59.000Z" }), line({}), line({ trace_id: "01HX", status: 404 }),
    line({ trace_id: undefined }), line({ trace_id: "cli-2", status: 404 }), line({ path: "/v1/tenant/branding" }),
    line({ action: "request.started" }), "null",
  ].join("\n");
  expect(cliLogoRequests(log, "2027-01-02T10:00:00.000Z")).toEqual([200, 404]);
});

// ---- Journey 2 ----

const settingOk = () => ({
  before: { value: false, active: 1, shown: false },
  save: { patch: 200, saved: 2, activate: 200, activated: 2 },
  after: { value: true, active: 2, saved: 2 },
  reloaded: { shown: true },
  final: { value: true, active: 2, saved: 2 },
});

test("AC-2: an activated setting that the reloaded Cockpit shows passes", () => {
  expect(judgeActivatedSetting(settingOk())).toMatchObject({ status: "passed", expected: expected[1] });
});

for (const [name, change, hint] of [
  ["a setting that was on already", (o) => { o.before.value = true; }, "before the change"],
  ["a Cockpit that shows another value first", (o) => { o.before.shown = true; }, "before the change"],
  ["a refused save", (o) => { o.save.patch = 409; }, "saving answered HTTP 409"],
  ["a refused activation", (o) => { o.save.activate = 409; }, "activating revision 2 answered HTTP 409"],
  ["an activation of another revision", (o) => { o.save.activated = 1; }, "activated revision 1"],
  ["an Engine on the old value", (o) => { o.after.value = false; }, "Engine reports false"],
  ["a text instead of a boolean", (o) => { o.after.value = "true"; }, 'Engine reports "true"'],
  ["a revision that never becomes active", (o) => { o.after.active = 1; }, "active revision is 1"],
  ["a reloaded Cockpit on the old value", (o) => { o.reloaded.shown = false; }, "reloaded Cockpit shows false"],
  ["a value lost after the reload", (o) => { o.final.value = false; }, "after the reload the Engine reports false"],
]) {
  test(`AC-2: ${name} fails`, () => {
    const o = settingOk();
    change(o);
    expect(judgeActivatedSetting(o)).toMatchObject({ status: "failed", actual: expect.stringContaining(hint) });
  });
}

// ---- The suite: blocked environment ----

test("Edge: without a database the suite exits 77 with one blocked verdict per selected journey", async () => {
  const dir = mkdtempSync("/tmp/qa14526-");
  try {
    writeFileSync(`${dir}/reservation.json`, JSON.stringify({ selectedCases: ids }));
    // No external database and no Docker on PATH: the environment cannot run the suite.
    const env = { ...process.env, PATH: process.env.PATH.split(":").filter((p) => !p.includes("docker")).join(":") };
    delete env.QA_EXTERNAL_DATABASE_URL;
    const child = Bun.spawn(["bash", "qa/cockpit/qa14526/local.sh", dir], { env, stdout: "pipe", stderr: "pipe" });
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
