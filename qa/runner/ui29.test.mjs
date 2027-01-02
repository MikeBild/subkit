import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { CANDIDATES, exercise, expected, FIELD, ids, judge, RUNTIME } from "../cli/ui29/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const suiteName = "launcher-ui29-cli";
const spec = readFileSync("features/UI-29-automate-4-cli-journeys/spec.md", "utf8");

test("AC-1 to AC-4: the harness covers exactly the spec's four journeys", () => {
  expect(ids).toEqual([
    "operator-maintenance-stop-finishes-gracefully-and-reopens-result",
    "operator-persist-upload-in-configured-filesystem-root",
    "operator-recover-startup-from-missing-storage-parent",
    "operator-refuse-activation-of-superseded-runtime-candidate",
  ]);
  const suite = catalog.suites[suiteName];
  expect(suite.kind).toBe("launcher");
  expect(suite.command).toEqual(["bash", "qa/cli/ui29/local.sh"]);
  expect(suite.cases).toEqual(ids);
  expect(suite.subjects).toContain("main");
  expect(suite.cleanupReceipt).toBe(true);
});

for (const [index, id] of ids.entries())
  test(`AC-${index + 1}/AC-5: ${id} is runnable, selected by --only and keeps the spec's criterion in English`, () => {
    const journey = catalog.journeys.find((row) => row.id === id);
    expect(["automated", "known-failing"]).toContain(journey.status);
    if (journey.status === "known-failing") expect(journey.reason?.length).toBeGreaterThan(40);
    expect(journey.suite).toBe(suiteName);
    expect(journey.source.path).toBe("qa/cli/ui29/cases.mjs");
    expect(selectedCases(catalog, suiteName, { kind: "main" }, [id])).toEqual([id]);
    expect(journey.criteria).toEqual([expected[index]]);
    expect(journey.expected).toBe(expected[index]);
    for (const text of [expected[index], journey.persona, journey.given, journey.action, journey.channel]) expect(spec).toContain(text);
    expect(germanTextLines(JSON.stringify(journey, null, 1))).toEqual([]);
  });

// ---- In-memory Engine, CLI and storage folder behind the ports ----

const ROOT = "/runtime/objects";
const MISSING = "/runtime/missing-parent/objects";
const REFUSAL = {
  event: "preflight.refused", code: "object_store_unreachable", reason: "root_parent_missing",
  detail: "root_parent_missing: the parent folder is missing. Create the parent folder of OBJECT_STORAGE_ROOT, or choose another folder.",
};
const sha256 = (text) => createHash("sha256").update(text).digest("hex");

function world(faults = {}) {
  const local = new Map();
  const files = new Map();
  const disk = new Map();
  const starts = [];
  const engine = { pid: 100, up: true, root: ROOT };
  let restarts = 0;
  const settings = { saved: 3, active: 3, revisions: new Map([[3, "info"]]) };
  const exited = () => ({ exit: 1, stdout: "", stderr: "connect ECONNREFUSED", sha256: sha256("") });
  const ports = {
    missingRoot: MISSING,
    wait: async () => {},
    file: async (name, text) => void local.set(name, text),
    cli: async (args) => {
      if (!engine.up) return exited();
      const printed = (stdout) => ({ exit: 0, stdout, stderr: "", sha256: sha256(stdout) });
      if (args[0] === "files" && args[1] === "upload") {
        expect(args.slice(3)).toEqual(["--json"]);
        if (faults.uploadFails) return { exit: 1, stdout: "", stderr: "HTTP 503", sha256: sha256("") };
        const text = local.get(args[2]);
        const id = `fid_${files.size + 1}`;
        files.set(id, { id, filename: args[2], size_bytes: text.length, sha256: sha256(text), text });
        if (!faults.storedElsewhere) disk.set(`tenant/${id}`, text);
        return printed(JSON.stringify({ id }));
      }
      if (args[0] === "files" && args[1] === "download") {
        expect(args.slice(3)).toEqual(["--output", "-"]);
        const row = files.get(args[2]);
        if (!row || (faults.fileLost && restarts)) return { exit: 1, stdout: "", stderr: "not found", sha256: sha256("") };
        return printed(faults.bytesChange && restarts ? `${row.text}!` : row.text);
      }
      expect(args).toEqual(["settings", "get", FIELD, "--json"]);
      return printed(JSON.stringify({ key: FIELD, value: faults.valueStays ? "info" : settings.revisions.get(settings.active) }));
    },
    request: async (path, { as, method = "GET", body } = {}) => {
      if (!engine.up) return { status: null, body: null, error: "fetch failed" };
      if (path === "/ready") return { status: 200, body: { status: "ready" } };
      if (path.startsWith("/v1/files/")) {
        const row = files.get(path.split("/").pop());
        if (faults.metadataLost && restarts) return { status: 404, body: { code: "not_found" } };
        const { text: _text, ...meta } = row;
        return { status: 200, body: faults.metadataChanges && restarts ? { ...meta, filename: "other.txt" } : meta };
      }
      if (path === RUNTIME) return { status: 200, body: { saved_revision: settings.saved, active_revision: settings.active } };
      if (path === "/v1/settings" && method === "PATCH") {
        expect(as).toBe("operator");
        expect(body).toMatchObject({ scope: "global", expected_revision: settings.saved });
        settings.saved += 1;
        settings.revisions.set(settings.saved, body.changes[FIELD]);
        return { status: 200, body: { saved_revision: settings.saved, active_revision: settings.active } };
      }
      const revision = Number(path.match(/^\/v1\/settings\/revisions\/(\d+)\/activate$/)?.[1]);
      if (!revision || method !== "POST" || as !== "operator") throw new Error(`unexpected request ${method} ${path} as ${as}`);
      if (revision !== settings.saved) {
        if (faults.staleActivates) settings.active = revision;
        if (faults.staleAccepted || faults.staleActivates) return { status: 200, body: { activation_status: "active" } };
        if (faults.staleBreaks) settings.active = 1;
        return { status: faults.staleStatus ?? 409, body: { code: faults.staleCode ?? "revision_conflict" } };
      }
      if (faults.newestRefused) return { status: 409, body: { code: "revision_conflict" } };
      if (!faults.newestIgnored) settings.active = revision;
      return { status: 200, body: { activation_status: faults.newestIgnored ? "failed" : "active" } };
    },
    stored: async (hash) => [...disk].filter(([, text]) => sha256(text) === hash).map(([path]) => path),
    parentExists: async () => Boolean(faults.parentCreated),
    stop: async () => {
      const { pid } = engine;
      engine.up = false;
      const events = [{ action: "shutdown.begin" }, ...(faults.hardKill ? [{ action: "shutdown.hard_kill" }] : []),
        ...(faults.noCompletion ? [] : [{ action: "shutdown.complete" }])];
      return { pid, exit: faults.stopExit ?? 0, forced: faults.forced ?? false, events };
    },
    start: async (root) => {
      starts.push(root ?? ROOT);
      if (!faults.samePid) engine.pid += 1;
      if (root === MISSING && !faults.startsAnyway) {
        if (faults.hangs) return { pid: engine.pid, ready: false, exit: null, events: [] };
        return { pid: engine.pid, ready: false, exit: faults.refusalExit ?? 3, events: faults.silent ? [] : [{ ...REFUSAL, ...faults.refusal }] };
      }
      if (root !== MISSING) restarts += 1;
      if (faults.neverReady && root !== MISSING) return { pid: engine.pid, ready: false, exit: 1, events: [] };
      if (faults.wipesDisk) disk.clear();
      engine.up = true;
      return { pid: engine.pid, ready: true, exit: null, events: [] };
    },
  };
  return { ports, starts };
}

const verdict = async (index, faults) => judge(index, await exercise(index, world(faults).ports));

for (const [index, id] of ids.entries())
  test(`AC-${index + 1}: ${id} passes on an Engine that keeps the criterion`, async () => {
    const result = await verdict(index);
    expect(result.status, result.actual).toBe("passed");
    expect(result.expected).toBe(expected[index]);
  });

const FAULTS = [
  [0, "a stop with an error code", { stopExit: 1 }, "exited 1 after SIGTERM"],
  [0, "a stop that had to be forced", { forced: true, stopExit: 137 }, "had to be killed"],
  [0, "a hard kill by the Engine itself", { hardKill: true }, "gave up its graceful shutdown"],
  [0, "a stop without a completed shutdown", { noCompletion: true }, "never recorded a completed shutdown"],
  [0, "an Engine that does not start again", { neverReady: true }, "did not become ready"],
  [0, "a file that is gone after the restart", { fileLost: true }, "the CLI download exited 1"],
  [0, "a file with other bytes after the restart", { bytesChange: true }, "other bytes"],
  [0, "a failed upload", { uploadFails: true }, "the upload exited 1"],
  [1, "a file outside the configured root", { storedElsewhere: true }, "not under the configured storage root"],
  [1, "an object that vanishes in the restart", { wipesDisk: true }, "after the restart the original content is not under"],
  [1, "metadata that is gone", { metadataLost: true }, "metadata answered HTTP 404"],
  [1, "metadata that changes", { metadataChanges: true }, "the file metadata changed"],
  [1, "a restart that keeps the process", { samePid: true }, "same process"],
  [1, "a file with other bytes", { bytesChange: true }, "other bytes"],
  [1, "an Engine that does not start again", { neverReady: true }, "did not become ready"],
  [2, "an Engine that starts without the parent", { startsAnyway: true }, "started although"],
  [2, "an Engine that neither starts nor ends", { hangs: true }, "neither became ready nor ended"],
  [2, "a refusal with exit code 0", { refusalExit: 0 }, "exited 0"],
  [2, "a refusal without a diagnostic", { silent: true }, "no startup refusal"],
  [2, "a refusal for another cause", { refusal: { reason: "root_not_writable" } }, "instead of root_parent_missing"],
  [2, "a refusal without a remedy", { refusal: { detail: "ENOENT: no such file or directory" } }, "names no remedy"],
  [2, "a refusal that creates the parent", { parentCreated: true }, "created the missing parent"],
  [2, "an Engine that stays down after the correction", { neverReady: true }, "did not become ready"],
  [2, "a file that is gone after the correction", { fileLost: true }, "the CLI download exited 1"],
  [2, "metadata that is gone after the correction", { metadataLost: true }, "metadata answered HTTP 404"],
  [3, "an accepted superseded candidate", { staleAccepted: true }, "answered HTTP 200"],
  [3, "a superseded candidate that becomes active", { staleActivates: true }, "the active revision changed from 3 to 4"],
  [3, "a refusal with another status", { staleStatus: 500 }, "answered HTTP 500"],
  [3, "a refusal that moves the active revision", { staleBreaks: true }, "the active revision changed from 3 to 1"],
  [3, "a newest candidate that is refused", { newestRefused: true }, "activating the newest revision 5 answered HTTP 409"],
  [3, "a newest candidate that stays inactive", { newestIgnored: true }, "reads active revision 3 instead of the newest revision 5"],
  [3, "a newest candidate without effect", { valueStays: true }, `the CLI reads ${FIELD} "info"`],
];
for (const [index, name, faults, hint] of FAULTS)
  test(`AC-${index + 1}: ${name} fails`, async () => {
    expect(await verdict(index, faults)).toMatchObject({ status: "failed", expected: expected[index], actual: expect.stringContaining(hint) });
  });

test("AC-3: the correction starts the Engine with its original root, also after one that should not have started", async () => {
  for (const faults of [{}, { startsAnyway: true }, { hangs: true }]) {
    const { ports, starts } = world(faults);
    await exercise(2, ports);
    expect(starts).toEqual([MISSING, ROOT]);
  }
});

test("AC-4: no candidate hides requests from the Engine-log check", () => {
  expect(CANDIDATES).toHaveLength(2);
  for (const level of CANDIDATES) expect(["debug", "trace"]).toContain(level);
});
