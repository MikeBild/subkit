import { expect, test } from "bun:test";
import { exercise, expected, ids, judge } from "../cli/qa14520-doctor/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const [id] = ids;
const suiteName = "launcher-qa14520-doctor-cli";
const journey = catalog.journeys.find((row) => row.id === id);

test(`AC-4/AC-5: ${id} is automated in the launcher suite that --only selects`, () => {
  expect(journey.status).toBe("automated");
  expect(journey.suite).toBe(suiteName);
  expect(journey.criteria).toEqual([expected[0]]);
  expect(journey.source.path).toBe("qa/cli/qa14520-doctor/cases.mjs");
  expect(selectedCases(catalog, suiteName, { kind: "main" }, [id])).toEqual([id]);
  expect(germanTextLines(JSON.stringify(journey, null, 1))).toEqual([]);
});

test("Rules: the suite is a main launcher with a cleanup receipt", () => {
  const suite = catalog.suites[suiteName];
  expect(suite.kind).toBe("launcher");
  expect(suite.command).toEqual(["bash", "qa/cli/qa14520-doctor/local.sh"]);
  expect(suite.cases).toEqual(ids);
  expect(suite.subjects).toContain("main");
  expect(suite.cleanupReceipt).toBe(true);
});

const HINT = "the engine is up but cannot reach its database; check DATABASE_URL and PostgreSQL";
function world(faults = {}) {
  let clock = Date.parse("2026-12-31T06:00:00.000Z");
  let up = true;
  let stopped = false;
  const actions = [];
  const failing = () => (!up && !faults.readinessIgnoresDatabase) || (stopped && up && faults.neverRecovers);
  const ports = {
    now: () => new Date(clock).toISOString(),
    wait: async (ms) => { clock += ms; },
    login: async () => ({ exit: 0, stdout: "", stderr: "" }),
    database: async (action) => {
      actions.push(action);
      up = action === "start";
      stopped ||= !up;
    },
    databaseReachable: async () => up,
    engineAlive: async () => !(faults.engineDies && stopped),
    open: async (path) => {
      if (path === "/health") return { status: 200, body: { status: "ok" } };
      const down = failing();
      return { status: down ? 503 : 200, body: { checks: { database: down ? "fail" : "pass" }, failing: down ? ["database"] : [] } };
    },
    cli: async (args) => {
      expect(args).toEqual(["doctor", "--json"]);
      if (faults.doctorCrashes && !up) return { exit: 1, stdout: "", stderr: "TypeError" };
      const down = failing() && !faults.doctorMissesDatabase;
      const detail = faults.doctorBlamesEngine && down ? "cannot reach engine" : `engine live=ok ready=${down ? "not_ready" : "ready"} database=${down ? "fail" : "pass"}`;
      const check = { name: "reachability", status: down ? "blocked" : "ok", detail, ...(down && !faults.noAdvice ? { hint: HINT } : {}) };
      return { exit: down ? 2 : 0, stderr: "", stdout: JSON.stringify({ overall: check.status, profile: { api_key_set: true }, checks: [check] }) };
    },
  };
  return { ports, actions };
}
const verdict = async (faults) => judge(0, await exercise(0, world(faults).ports));

test("AC-4: doctor names the failed database during the outage and reopens as reachable", async () => {
  const state = world();
  const result = judge(0, await exercise(0, state.ports));
  expect(result.status, result.actual).toBe("passed");
  expect(state.actions).toEqual(["stop", "start"]);
  expect(result.seen.outage.http).toEqual({ health: 200, live: "ok", ready: 503, database: "fail", failing: ["database"] });
});

for (const [name, faults, message] of [
  ["a doctor that calls the Engine reachable", { doctorMissesDatabase: true }, 'during the outage doctor exited 0 with reachability "ok" instead of 2 "blocked"'],
  ["a doctor that reports the Engine as down", { doctorBlamesEngine: true }, "during the outage doctor did not identify the Engine as live"],
  ["a doctor without the advice", { noAdvice: true }, "during the outage doctor did not advise DATABASE_URL and PostgreSQL"],
  ["a doctor that crashes", { doctorCrashes: true }, "during the outage doctor --json exited 1 without a reachability check: TypeError"],
  ["a readiness that ignores the database", { readinessIgnoresDatabase: true }, "during the outage public readiness read as HTTP 200"],
  ["an Engine that does not recover", { neverRecovers: true }, "after the recovery public readiness read as HTTP 503"],
  ["an Engine that dies in the outage", { engineDies: true }, "during the outage the Engine process no longer ran"],
])
  test(`AC-4: ${name} fails`, async () => {
    const result = await verdict(faults);
    expect(result.status).toBe("failed");
    expect(result.actual).toContain(message);
  });

test("AC-4: PostgreSQL starts again when an observation throws during the outage", async () => {
  const state = world();
  const open = state.ports.open;
  state.ports.open = async (path) => {
    if (state.actions.length === 1) throw new Error("connection reset");
    return open(path);
  };
  await expect(exercise(0, state.ports)).rejects.toThrow("connection reset");
  expect(state.actions).toEqual(["stop", "start"]);
});
