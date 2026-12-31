import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { exercise, expected, FIELD, id, judge, RESTART, SETTLE_MS, STATUS } from "../cli/ui28/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const journey = catalog.journeys.find((row) => row.id === id);
const suiteName = "launcher-ui28-cli";
const spec = readFileSync("features/UI-28-automate-1-cli-journeys/spec.md", "utf8");

test(`AC-1/AC-2: ${id} runs in the launcher suite that --only selects`, () => {
  expect(id).toBe("operator-keeps-pending-settings-when-unsupervised-restart-is-refused");
  expect(["automated", "known-failing"]).toContain(journey.status);
  if (journey.status === "known-failing") expect(journey.reason?.length).toBeGreaterThan(40);
  expect(journey.suite).toBe(suiteName);
  expect(journey.source.path).toBe("qa/cli/ui28/cases.mjs");
  const suite = catalog.suites[suiteName];
  expect(suite.kind).toBe("launcher");
  expect(suite.command).toEqual(["bash", "qa/cli/ui28/local.sh"]);
  expect(suite.cases).toEqual([id]);
  expect(suite.subjects).toContain("main");
  expect(suite.cleanupReceipt).toBe(true);
  expect(selectedCases(catalog, suiteName, { kind: "main" }, [id])).toEqual([id]);
});

test("Rules: the journey keeps the spec's criterion and is English", () => {
  expect(journey.criteria).toEqual([expected]);
  expect(journey.expected).toBe(expected);
  for (const text of [expected, journey.persona, journey.given, journey.action, journey.channel]) expect(spec).toContain(text);
  expect(germanTextLines(JSON.stringify(journey, null, 1))).toEqual([]);
});

// ---- In-memory Engine behind the ports ----

function world(faults = {}) {
  const revisions = new Map([[1, { revision: 1, status: "active", pending_restart_fields: [], document: { errors: { ring_size: 100 } } }]]);
  const engine = { boot: "boot-1", started: "2026-01-01T00:00:00.000Z", saved: 1, active: 1 };
  let restartAt = null;
  let clock = 0;
  const reboot = () => Object.assign(engine, { boot: "boot-2", started: "2026-01-01T00:01:00.000Z" });
  const status = () => {
    if (restartAt !== null && clock >= restartAt) reboot();
    const saved = revisions.get(engine.saved);
    return {
      boot_id: engine.boot,
      started_at: engine.started,
      saved_revision: engine.saved,
      active_revision: engine.active,
      activation_status: saved.status,
      restart_supervised: faults.supervised ?? false,
      pending_restart_fields: engine.saved === engine.active ? [] : saved.pending_restart_fields,
    };
  };
  const request = async (path, { as, method = "GET", body } = {}) => {
    if (engine.ended) throw new Error("fetch failed");
    if (path === STATUS && as === "peer") return status();
    if (path === "/v1/settings" && method === "PATCH" && as === "operator") {
      expect(body).toMatchObject({ scope: "global", expected_revision: engine.saved });
      engine.saved += 1;
      revisions.set(engine.saved, { revision: engine.saved, status: "saved", pending_restart_fields: [FIELD],
        document: { errors: { ring_size: body.changes[FIELD] } } });
      return { saved_revision: engine.saved };
    }
    if (path === `/v1/settings/revisions/${engine.saved}/activate` && method === "POST" && as === "operator") {
      const row = revisions.get(engine.saved);
      if (faults.appliedAtOnce) {
        engine.active = engine.saved;
        row.status = "active";
      } else row.status = "restart_required";
      return { activation_status: row.status };
    }
    if (path.startsWith("/v1/settings/revisions/") && as === "peer") return structuredClone(revisions.get(Number(path.split("/").pop())));
    throw new Error(`unexpected request ${method} ${path} as ${as}`);
  };
  const cli = async (args) => {
    expect(args).toEqual(["system", "restart", "--wait", "--json"]);
    if (faults.noRequest) return { exit: 1, stdout: "", stderr: "", calls: [] };
    const answer = faults.answer ?? { status: 409, code: "not_supervised" };
    if (faults.rebootsAtOnce) reboot();
    if (faults.ends) engine.ended = true;
    if (faults.rebootsLater) restartAt = clock + 250;
    if (faults.activates) {
      engine.active = engine.saved;
      revisions.get(engine.saved).status = "active";
    }
    if (faults.dropsRevision) engine.saved = 1;
    if (faults.losesField) revisions.get(engine.saved).pending_restart_fields = [];
    if (faults.changesValue) revisions.get(engine.saved).document.errors.ring_size = 100;
    if (faults.failsRevision) revisions.get(engine.saved).status = "failed";
    const call = { method: "POST", path: RESTART, ...answer };
    return {
      exit: "exit" in faults ? faults.exit : 1,
      stdout: faults.stdout ?? `${JSON.stringify({ accepted: false, code: "not_supervised", message: "off" })}\n`,
      stderr: "",
      calls: faults.retries ? [call, call] : [call],
    };
  };
  return { request, cli, wait: async (ms) => { clock += ms; } };
}

const verdict = async (faults) => judge(await exercise(world(faults)));

test("AC-1: a refused restart with the same boot and pending revision passes", async () => {
  const result = await verdict();
  expect(result.status, result.actual).toBe("passed");
  expect(result.expected).toBe(expected);
  const { baseline, pending, reopened, settled } = result.observation;
  expect(pending.status.saved_revision).toBeGreaterThan(baseline.status.saved_revision);
  expect(reopened).toEqual(pending);
  expect(settled).toEqual(pending);
  expect(SETTLE_MS).toBeGreaterThanOrEqual(2000);
});

for (const [name, faults, hint] of [
  ["a supervised Engine", { supervised: true }, "is declared supervised"],
  ["a setting that applies without a restart", { appliedAtOnce: true }, "does not wait for a restart"],
  ["a CLI that sends no restart request", { noRequest: true }, "sent 0 restart requests"],
  ["a CLI that repeats the refused request", { retries: true }, "sent 2 restart requests"],
  ["an accepted restart", { answer: { status: 202 } }, "answered HTTP 202"],
  ["another refusal code", { answer: { status: 409, code: "nothing_pending" } }, 'HTTP 409 "nothing_pending"'],
  ["a refusal with another status", { answer: { status: 500, code: "not_supervised" } }, "answered HTTP 500"],
  ["a CLI that exits 0", { exit: 0 }, "exited 0"],
  ["a CLI killed without an exit code", { exit: null }, "exited null"],
  ["a CLI that reports acceptance", { stdout: '{"accepted":true}' }, "CLI printed"],
  ["a CLI that prints another code", { stdout: '{"accepted":false,"code":"not_ready"}' }, "CLI printed"],
  ["a CLI without JSON output", { stdout: "refused" }, "CLI printed"],
  ["an Engine that restarts at once", { rebootsAtOnce: true }, "boot_id changed right after"],
  ["an Engine that restarts a moment later", { rebootsLater: true }, `boot_id changed ${SETTLE_MS} ms after`],
  ["an Engine that ends itself", { ends: true }, "could not be reopened right after the restart request: fetch failed"],
  ["a refusal that applies the revision", { activates: true }, "active_revision changed"],
  ["a refusal that drops the revision", { dropsRevision: true }, "saved_revision changed"],
  ["a refusal that fails the revision", { failsRevision: true }, "activation_status changed"],
  ["a refusal that clears the pending field", { losesField: true }, "pending_restart_fields changed"],
  ["a refusal that changes the saved value", { changesValue: true }, `${FIELD} changed`],
])
  test(`AC-1: ${name} fails`, async () => {
    expect(await verdict(faults)).toMatchObject({ status: "failed", expected, actual: expect.stringContaining(hint) });
  });

test("AC-1: an accepted restart that ends the Engine reports the acceptance, not only the lost connection", async () => {
  const result = await verdict({ ends: true, answer: { status: 202 } });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("answered HTTP 202");
  expect(result.actual).toContain("could not be reopened");
});
