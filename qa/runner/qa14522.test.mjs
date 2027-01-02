import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { exercise, expected, ids, judge, SETTLE_MS } from "../cli/qa14522/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const suiteName = "launcher-qa14522-cli";
const spec = readFileSync("features/QA-14522-automate-2-cli-journeys/spec.md", "utf8");
const [batch, storage] = ids;

test("AC-3: the suite is a main launcher with a cleanup receipt and lists both journeys", () => {
  expect(ids).toEqual([
    "operator-reject-invalid-runtime-batch-without-partial-write",
    "operator-reject-live-storage-root-change-without-moving-objects",
  ]);
  const suite = catalog.suites[suiteName];
  expect(suite.kind).toBe("launcher");
  expect(suite.command).toEqual(["bash", "qa/cli/qa14522/local.sh"]);
  expect(suite.cases).toEqual(ids);
  expect(suite.subjects).toContain("main");
  expect(suite.cleanupReceipt).toBe(true);
});

for (const [index, id] of ids.entries()) {
  const journey = catalog.journeys.find((row) => row.id === id);
  test(`AC-${index + 1}/AC-3: ${id} runs in the launcher suite that --only selects`, () => {
    expect(["automated", "known-failing"]).toContain(journey.status);
    if (journey.status === "known-failing") expect(journey.reason?.length).toBeGreaterThan(40);
    expect(journey.suite).toBe(suiteName);
    expect(journey.source.path).toBe("qa/cli/qa14522/cases.mjs");
    expect(selectedCases(catalog, suiteName, { kind: "main" }, [id])).toEqual([id]);
  });

  test(`Rules: ${id} keeps the spec's criterion and is English`, () => {
    expect(journey.criteria).toEqual([expected[id]]);
    expect(journey.expected).toBe(expected[id]);
    for (const text of [expected[id], journey.persona, journey.given, journey.action, journey.channel]) expect(spec).toContain(text);
    expect(germanTextLines(JSON.stringify(journey, null, 1))).toEqual([]);
  });
}

// ---- In-memory Engine, signed CLI and disk behind the ports ----

const sha256 = (text) => createHash("sha256").update(text).digest("hex");
const LIVE = "/runtime/objects";
const OTHER = "/runtime/other-objects";
const ROOT = "storage.filesystem.root";

function world(faults = {}) {
  const revisions = [{ revision: 1, document: { log: { level: "info" } } }];
  const digest = (row) => sha256(JSON.stringify(row.document));
  const effective = { "log.level": "info", "errors.ring_size": 100, "storage.backend": "filesystem", [ROOT]: LIVE };
  const disk = { [LIVE]: [], [OTHER]: [] };
  const files = new Map();
  const local = new Map();
  let active = 1;
  let clock = 0;
  let late = null;
  let refusedOnce = false;
  let sequence = 0;

  const saved = () => revisions.at(-1).revision;
  const add = (changes) => revisions.push({ revision: saved() + 1, changes, document: { ...revisions.at(-1).document, ...changes } });
  const refusal = { status: 422, body: { code: "validation_failed" } };
  const refuseBatch = (changes) => {
    refusedOnce = true;
    if (faults.savesRevision) add({ "log.level": changes["log.level"] });
    if (faults.dropsInvalidRevision) revisions.push({ ...revisions.at(-1), listedOnly: true, revision: 7 });
    if (faults.rewritesRevision) revisions[0].document = { log: { level: changes["log.level"] } };
    if (faults.appliesLevel) effective["log.level"] = changes["log.level"];
    if (faults.appliesRing) effective["errors.ring_size"] = 0;
    if (faults.appliesLate) late = { at: clock + 250, level: changes["log.level"] };
    return faults.batchAnswer ?? refusal;
  };
  const editStorage = (kind, value) => {
    const answer = faults[kind];
    if (faults.movesRoot) effective[ROOT] = value;
    if (faults.movesSilently) faults.writesTo = value;
    if (faults.movesObjects) disk[value].push(...disk[LIVE].splice(0));
    if (faults.renamesObjects) for (const row of disk[LIVE]) row.path = `moved/${row.path}`;
    if (faults.savesStorageRevision) add({});
    return answer ?? refusal;
  };
  const read = (path, as) => {
    if (late && clock >= late.at) effective["log.level"] = late.level;
    if (faults.cliSeesOther && as === "cli" && refusedOnce) return "debug";
    return effective[path];
  };

  const request = async (path, { as, method = "GET", body } = {}) => {
    if (method === "GET") {
      expect(as).toBe("peer");
      if (path === "/v1/settings/runtime") {
        const visible = revisions.filter((row) => !row.listedOnly).at(-1).revision;
        return { status: 200, body: { saved_revision: visible, active_revision: active, activation_status: "active", pending_restart_fields: [] } };
      }
      if (path === "/v1/settings/revisions")
        return { status: 200, body: { items: revisions.map((row) => ({ revision: row.revision, digest: digest(row) })) } };
      return { status: 200, body: { value: read(path.slice("/v1/settings/".length), as) } };
    }
    expect(as).toBe("operator");
    if (path === "/v1/settings" && method === "PATCH") {
      expect(body.scope).toBe("global");
      if (ROOT in body.changes) return editStorage("patchAnswer", body.changes[ROOT]);
      if ("errors.ring_size" in body.changes) {
        expect(Object.keys(body.changes)).toEqual(["log.level", "errors.ring_size"]);
        return refuseBatch(body.changes);
      }
      if (faults.levelInvalid) return refusal;
      if (body.expected_revision !== saved()) return { status: 409, body: { code: "revision_conflict" } };
      add(body.changes);
      return { status: 200, body: { saved_revision: saved() } };
    }
    if (method === "POST" && path === `/v1/settings/revisions/${saved()}/activate`) {
      active = saved();
      if (!faults.neverEffective) Object.assign(effective, revisions.at(-1).changes);
      return { status: 200, body: { activation_status: "active" } };
    }
    if (method === "PUT" && path === `/v1/settings/${ROOT}`) return editStorage(body.force ? "forceAnswer" : "putAnswer", body.value);
    throw new Error(`unexpected request ${method} ${path}`);
  };

  const cli = async (args) => {
    const done = (stdout, exit = 0) => ({ exit, stdout, stderr: exit ? "refused" : "" });
    if (args[0] === "settings" && args[1] === "get") return done(JSON.stringify({ path: args[2], value: read(args[2], "cli") }));
    if (args[0] === "files" && args[1] === "upload") {
      if (faults.uploadFails && files.size) return done("", 1);
      const text = local.get(args[2]);
      const id = `fid_${++sequence}`;
      files.set(id, text);
      if (!(faults.notOnDisk && sequence > 1)) disk[faults.writesTo ?? LIVE].push({ path: `objects/${id}`, sha256: sha256(text) });
      if (faults.writesTwice && sequence > 1) disk[LIVE].push({ path: `copy/${id}`, sha256: sha256(text) });
      return done(JSON.stringify({ id }));
    }
    if (args[0] === "files" && args[1] === "download") {
      const text = files.get(args[2]);
      if (faults.losesFirst && args[2] === "fid_1") return done("", 1);
      return done(faults.corrupts ? `${text}!` : text);
    }
    throw new Error(`unexpected CLI call ${args.join(" ")}`);
  };

  return {
    request,
    cli,
    roots: { live: LIVE, other: OTHER },
    wait: async (ms) => { clock += ms; },
    write: async (name, text) => { local.set(`/work/${name}`, text); return `/work/${name}`; },
    disk: async (root) => structuredClone(disk[root]),
  };
}

const verdict = async (id, faults) => judge(id, await exercise(id, world(faults)));

test("AC-1: a refused batch without a trace passes, and the control proves the readback", async () => {
  const result = await verdict(batch);
  expect(result.status, result.actual).toBe("passed");
  expect(result.expected).toBe(expected[batch]);
  const { baseline, reopened, settled, control } = result.observation;
  expect(reopened).toEqual(baseline);
  expect(settled).toEqual(baseline);
  expect(control.effective).toEqual({ http: "debug", cli: "debug" });
  expect(SETTLE_MS).toBeGreaterThanOrEqual(2000);
});

test("AC-2: a refused root change with later uploads in the original folder passes", async () => {
  const result = await verdict(storage);
  expect(result.status, result.actual).toBe("passed");
  expect(result.expected).toBe(expected[storage]);
  expect(result.observation.attempts.map((row) => row.status)).toEqual([422, 422, 422]);
  expect(result.observation.after.disk.live).toHaveLength(2);
});

const accepted = { status: 200, body: {} };
for (const [id, criterion, cases] of [
  [batch, "AC-1", [
    ["an accepted batch", { batchAnswer: accepted }, "answered HTTP 200"],
    ["a server error", { batchAnswer: { status: 500, body: { code: "internal" } } }, "answered HTTP 500"],
    ["a conflict instead of a validation error", { batchAnswer: { status: 409, body: { code: "revision_conflict" } } }, "answered HTTP 409"],
    ["a revision with the valid half", { savesRevision: true }, "saved_revision changed right after"],
    ["a revision that only the history lists", { dropsInvalidRevision: true }, "revisions changed right after"],
    ["a rewritten active revision", { rewritesRevision: true }, "revisions changed right after"],
    ["an applied log level", { appliesLevel: true }, "log.level over HTTP changed right after"],
    ["an applied ring size", { appliesRing: true }, "errors.ring_size over HTTP changed right after"],
    ["a log level that applies a moment later", { appliesLate: true }, `log.level over HTTP changed ${SETTLE_MS} ms after`],
    ["a CLI that reads another level", { cliSeesOther: true }, "log.level in the CLI changed right after"],
    ["a log level that is invalid on its own", { levelInvalid: true }, "the valid log level alone answered HTTP 422"],
    ["a readback that never shows a change", { neverEffective: true }, "the readback cannot show a change"],
  ]],
  [storage, "AC-2", [
    ["an accepted PUT", { putAnswer: accepted }, "PUT answered HTTP 200"],
    ["a PUT that only asks for force", { putAnswer: { status: 409, body: { code: "restart_required" } } }, "PUT answered HTTP 409"],
    ["an accepted forced PUT", { forceAnswer: accepted }, "PUT with force answered HTTP 200"],
    ["an accepted PATCH", { patchAnswer: accepted }, "PATCH answered HTTP 200"],
    ["a changed binding", { movesRoot: true }, `${ROOT} over HTTP is "${OTHER}"`],
    ["a saved revision", { savesStorageRevision: true }, "saved_revision changed"],
    ["an upload into the other folder", { movesSilently: true }, "the later upload is stored 0 times in the original folder"],
    ["an upload that reaches no disk", { notOnDisk: true }, "the later upload is stored 0 times"],
    ["an upload stored twice", { writesTwice: true }, "the later upload is stored 2 times"],
    ["a refused upload", { uploadFails: true }, "the later upload exited 1"],
    ["other bytes on download", { corrupts: true }, "does not read back"],
    ["an earlier file that is gone", { losesFirst: true }, "the earlier file does not read back with the same bytes (exit 1): refused"],
    ["objects moved to the other folder", { movesObjects: true }, "the earlier file moved"],
    ["objects renamed in the folder", { renamesObjects: true }, "the earlier file moved"],
  ]],
])
  for (const [name, faults, hint] of cases)
    test(`${criterion}: ${name} fails`, async () => {
      expect(await verdict(id, faults)).toMatchObject({ status: "failed", expected: expected[id], actual: expect.stringContaining(hint) });
    });
