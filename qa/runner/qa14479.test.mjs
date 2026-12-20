import { expect, test } from "bun:test";
import { exercise, expected, ids, judge } from "../http-audit/qa14479/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const journey = (id) => catalog.journeys.find((row) => row.id === id);
const suiteName = "launcher-qa14479-http-audit";

for (const [index, id] of ids.entries()) {
  test(`AC-${index + 1}/AC-4: ${id} is automated in the launcher suite that --only selects`, () => {
    expect(journey(id)?.status).toBe("automated");
    expect(journey(id).suite).toBe(suiteName);
    expect(journey(id).criteria).toEqual([expected[index]]);
    expect(journey(id).expected).toBe(expected[index]);
    const suite = catalog.suites[suiteName];
    expect(suite.cases).toContain(id);
    expect(suite.subjects).toContain("main");
    expect(selectedCases(catalog, suiteName, { kind: "main" }, [id])).toEqual([id]);
  });

  test(`Rules: ${id} journey text is English`, () => {
    expect(germanTextLines(JSON.stringify(journey(id), null, 1))).toEqual([]);
  });
}

test("AC-1..AC-3: the launcher suite runs local.sh and lists exactly the three journeys", () => {
  const suite = catalog.suites[suiteName];
  expect(suite.kind).toBe("launcher");
  expect(suite.command).toEqual(["bash", "qa/http-audit/qa14479/local.sh"]);
  expect(suite.cases).toEqual(ids);
  expect(suite.cleanupReceipt).toBe(true);
});

// ---- Pure verdicts ----

const rotationOk = {
  user: "usr_h", keys: { original: "key_1", replacement: "key_2" }, tasks: { first: "tsk_1", second: "tsk_2" },
  revoked: { status: 401, code: "unauthorized" }, byOriginal: ["tsk_1"], byReplacement: ["tsk_2"],
  details: [
    { id: "aud_1", resource_id: "tsk_1", actor_id: "usr_h", api_key_id: "key_1", access_type: "api_key" },
    { id: "aud_2", resource_id: "tsk_2", actor_id: "usr_h", api_key_id: "key_2", access_type: "api_key" },
  ],
};
const withDetail = (index, patch) => ({
  ...rotationOk, details: rotationOk.details.map((row, at) => (at === index ? { ...row, ...patch } : row)),
});

test("AC-1: key filters and entry details that name the used key and the same person pass", () => {
  expect(judge(0, rotationOk)).toMatchObject({ status: "passed", expected: expected[0] });
});

test("AC-1: a filter by the original key that also returns the replacement's event fails", () => {
  const row = judge(0, { ...rotationOk, byOriginal: ["tsk_1", "tsk_2"] });
  expect(row.status).toBe("failed");
  expect(row.actual).toContain("api_key_id=original");
});

test("AC-1: a filter by the replacement key that misses its event fails", () => {
  expect(judge(0, { ...rotationOk, byReplacement: [] }).status).toBe("failed");
});

test("AC-1: an entry detail that names the original key for the later event fails", () => {
  const row = judge(0, withDetail(1, { api_key_id: "key_1" }));
  expect(row.status).toBe("failed");
  expect(row.actual).toContain("after rotation");
});

test("AC-1: an entry detail without the verified key (only recorded metadata) fails", () => {
  expect(judge(0, withDetail(0, { api_key_id: null })).status).toBe("failed");
});

test("AC-1: an entry detail that names another person or no api_key access fails", () => {
  expect(judge(0, withDetail(0, { actor_id: "usr_other" })).status).toBe("failed");
  expect(judge(0, withDetail(1, { access_type: "browser_session" })).status).toBe("failed");
});

test("AC-1: a missing entry detail fails", () => {
  expect(judge(0, { ...rotationOk, details: rotationOk.details.slice(0, 1) }).status).toBe("failed");
});

const cutoffOk = {
  tasks: { earlier: "tsk_1", boundary: "tsk_2" },
  entries: {
    earlier: { id: "aud_1", ts: "2026-12-20T05:00:00.100Z", resource_id: "tsk_1" },
    boundary: { id: "aud_2", ts: "2026-12-20T05:00:00.180Z", resource_id: "tsk_2" },
  },
  cutoff: "2026-12-20T05:00:00.180Z",
  upTo: ["aud_1"], following: ["aud_2"], widened: ["aud_2", "aud_1"],
};

test("AC-2: ts_to excluding the boundary row that then appears once in the following window passes", () => {
  expect(judge(1, cutoffOk)).toMatchObject({ status: "passed", expected: expected[1] });
});

test("AC-2: ts_to that still includes the boundary row (inclusive bound) fails", () => {
  const row = judge(1, { ...cutoffOk, upTo: ["aud_1", "aud_2"] });
  expect(row.status).toBe("failed");
  expect(row.actual).toContain("ts_to=2026-12-20T05:00:00.180Z");
});

test("AC-2: a boundary row missing from the following window fails", () => {
  expect(judge(1, { ...cutoffOk, following: [] }).status).toBe("failed");
});

test("AC-2: a boundary row that appears twice in the following window fails", () => {
  expect(judge(1, { ...cutoffOk, following: ["aud_2", "aud_2"] }).status).toBe("failed");
});

test("AC-2: a bound one millisecond later that still misses the boundary row fails", () => {
  expect(judge(1, { ...cutoffOk, widened: ["aud_1"] }).status).toBe("failed");
});

test("AC-2: a boundary entry without a parseable timestamp fails", () => {
  expect(judge(1, { ...cutoffOk, cutoff: null }).status).toBe("failed");
  expect(judge(1, { ...cutoffOk, entries: { ...cutoffOk.entries, boundary: null } }).status).toBe("failed");
});

const deactivationOk = {
  member: { id: "usr_m", status: "active" }, execution: "exe_1", started: "succeeded",
  before: { id: "exe_1", status: "succeeded", principal_id: "usr_m", caller_kind: "user" },
  after: { id: "exe_1", status: "succeeded", principal_id: "usr_m", caller_kind: "user" },
  accessBefore: { status: 200, code: null }, accessAfter: { status: 401, code: "unauthorized" },
};

test("AC-3: the reopened run keeping its status and stored caller after deactivation passes", () => {
  expect(judge(2, deactivationOk)).toMatchObject({ status: "passed", expected: expected[2] });
});

test("AC-3: a reopened run that lost or replaced its caller fails", () => {
  const row = judge(2, { ...deactivationOk, after: { ...deactivationOk.after, principal_id: null } });
  expect(row.status).toBe("failed");
  expect(row.actual).toContain("reopened run");
  expect(judge(2, { ...deactivationOk, after: { ...deactivationOk.after, caller_kind: "system" } }).status).toBe("failed");
});

test("AC-3: a run whose status changed after deactivation fails", () => {
  expect(judge(2, { ...deactivationOk, after: { ...deactivationOk.after, status: "failed" } }).status).toBe("failed");
});

test("AC-3: a deactivated member whose key still authenticates fails", () => {
  expect(judge(2, { ...deactivationOk, accessAfter: { status: 200, code: null } }).status).toBe("failed");
});

test("AC-3: a member that was not active or a run that did not succeed fails", () => {
  expect(judge(2, { ...deactivationOk, member: { id: "usr_m", status: "invited" } }).status).toBe("failed");
  expect(judge(2, { ...deactivationOk, started: "failed" }).status).toBe("failed");
});

// ---- exercise against an in-memory Engine ----

function engine(faults = {}) {
  const calls = [];
  const users = new Map([["key_owner", "usr_owner"], ["key_auditor", "usr_auditor"]]);
  const keys = new Map([["key_owner", { id: "kid_owner" }], ["key_auditor", { id: "kid_auditor" }]]);
  const people = new Map();
  const audit = [];
  const runs = new Map();
  let next = 0;
  let clock = Date.parse("2026-12-20T05:00:00.000Z");
  const id = (prefix) => `${prefix}_${++next}`;
  const reply = (status, body = null) => ({ status, body });
  const handle = (path, { key, method = "GET", body } = {}) => {
    const url = new URL("http://engine" + path);
    const query = Object.fromEntries(url.searchParams);
    const segments = url.pathname.split("/");
    const actor = users.get(key);
    if (!actor || people.get(actor)?.status === "inactive") return reply(401, { code: "unauthorized" });
    const verifiedKey = [...keys.entries()].find(([plaintext]) => plaintext === key)?.[1].id;
    if (method === "POST" && url.pathname === "/v1/identity/users") {
      const user = { id: id("usr"), status: "active", role: body.role };
      people.set(user.id, user);
      return reply(201, user);
    }
    if (method === "DELETE" && url.pathname.startsWith("/v1/identity/users/")) {
      people.get(segments[4]).status = "inactive";
      return reply(204);
    }
    if (method === "POST" && url.pathname === "/v1/identity/api-keys") {
      const issued = { id: id("kid"), plaintext_key: id("secret") };
      keys.set(issued.plaintext_key, { id: issued.id });
      users.set(issued.plaintext_key, body.owner_id);
      return reply(201, issued);
    }
    if (method === "POST" && url.pathname.endsWith("/rotate")) {
      const issued = { id: id("kid"), plaintext_key: id("secret") };
      keys.set(issued.plaintext_key, { id: issued.id });
      users.set(issued.plaintext_key, actor);
      return reply(200, { old: { id: segments[4] }, new: issued });
    }
    if (method === "DELETE" && url.pathname.startsWith("/v1/identity/api-keys/")) {
      for (const [plaintext, row] of keys) if (row.id === segments[4]) users.delete(plaintext);
      return reply(204);
    }
    if (url.pathname === "/v1/identity/whoami") return reply(200, { id: actor });
    if (method === "POST" && url.pathname === "/v1/tasks") {
      const task = { id: id("tsk"), name: body.name };
      clock += 80;
      audit.push({ id: id("aud"), ts: new Date(clock).toISOString(), action: "task.created", resource_type: "task",
        resource_id: task.id, actor_id: actor, api_key_id: faults.keyless ? null : verifiedKey, access_type: "api_key" });
      return reply(201, task);
    }
    if (method === "POST" && url.pathname === "/v1/executions") {
      const run = { id: id("exe"), status: "succeeded", caller: { principal_id: actor, kind: "user" } };
      runs.set(run.id, run);
      return reply(200, { execution_id: run.id, status: run.status });
    }
    if (url.pathname.startsWith("/v1/executions/")) {
      const run = runs.get(segments[3]);
      const deactivated = people.get(run.caller.principal_id)?.status === "inactive";
      return reply(200, faults.dropCaller && deactivated ? { ...run, caller: null } : run);
    }
    if (url.pathname === "/v1/audit-log") {
      const items = audit.filter((row) => (!query.action || row.action === query.action) &&
        (!query.resource_type || row.resource_type === query.resource_type) &&
        (!query.actor_id || row.actor_id === query.actor_id) &&
        (!query.api_key_id || row.api_key_id === query.api_key_id || (faults.keyFilterIgnored)) &&
        (!query.ts_from || Date.parse(row.ts) >= Date.parse(query.ts_from)) &&
        (!query.ts_to || (faults.inclusiveTo ? Date.parse(row.ts) <= Date.parse(query.ts_to) : Date.parse(row.ts) < Date.parse(query.ts_to))));
      return reply(200, { items });
    }
    if (url.pathname.startsWith("/v1/audit-log/")) return reply(200, audit.find((row) => row.id === segments[3]));
    throw new Error("unexpected " + method + " " + path);
  };
  const named = { owner: "key_owner", auditor: "key_auditor" };
  const credential = (options) => ({ ...options, key: options.key ?? named[options.as] });
  const ports = {
    request: async (path, options = {}) => {
      calls.push({ as: options.as ?? "case", method: options.method ?? "GET", path });
      const { status, body } = handle(path, credential(options));
      if (status >= 300) throw new Error(`${options.method ?? "GET"} ${path} HTTP ${status}`);
      return body;
    },
    probe: async (path, options = {}) => {
      calls.push({ as: options.as ?? "case", method: options.method ?? "GET", path });
      const { status, body } = handle(path, credential(options));
      return { status, code: body?.code ?? null };
    },
    wait: async () => {},
  };
  return { calls, ports };
}
const readsBy = (calls, who) => calls.filter((call) => call.path.startsWith("/v1/audit-log") || call.path.startsWith("/v1/executions/"))
  .every((call) => call.as === who);

test("AC-1: exercise rotates and revokes the key, then reads back only as the independent auditor", async () => {
  const { calls, ports } = engine();
  const observation = await exercise(0, ports);
  expect(judge(0, observation).status).toBe("passed");
  expect(observation.revoked.status).toBe(401);
  expect(readsBy(calls, "auditor")).toBe(true);
  expect(calls.some((call) => call.method === "DELETE" && call.path.startsWith("/v1/identity/api-keys/"))).toBe(true);
  expect(calls.filter((call) => call.path.includes("api_key_id=")).length).toBe(2);
  expect(calls.filter((call) => /^\/v1\/audit-log\/[^?]/.test(call.path)).length).toBe(2);
});

test("AC-1: exercise reports an ignored key filter or an entry without the verified key as failed", async () => {
  expect(judge(0, await exercise(0, engine({ keyFilterIgnored: true }).ports)).status).toBe("failed");
  expect(judge(0, await exercise(0, engine({ keyless: true }).ports)).status).toBe("failed");
});

test("AC-2: exercise splits at the timestamp of the entry detail and reads back as the auditor", async () => {
  const { calls, ports } = engine();
  const observation = await exercise(1, ports);
  expect(judge(1, observation).status).toBe("passed");
  expect(readsBy(calls, "auditor")).toBe(true);
  expect(calls.some((call) => call.path.includes("ts_to=" + encodeURIComponent(observation.cutoff)))).toBe(true);
  expect(calls.some((call) => call.path.includes("ts_from=" + encodeURIComponent(observation.cutoff)))).toBe(true);
});

test("AC-2: exercise reports an inclusive ts_to as failed", async () => {
  expect(judge(1, await exercise(1, engine({ inclusiveTo: true }).ports)).status).toBe("failed");
});

test("AC-3: exercise deactivates as the owner and reopens the run as the different administrator", async () => {
  const { calls, ports } = engine();
  const observation = await exercise(2, ports);
  expect(judge(2, observation).status).toBe("passed");
  expect(readsBy(calls, "auditor")).toBe(true);
  expect(calls.find((call) => call.method === "DELETE").as).toBe("owner");
  expect(observation.accessAfter.status).toBe(401);
});

test("AC-3: exercise reports a caller lost after deactivation as failed", async () => {
  expect(judge(2, await exercise(2, engine({ dropCaller: true }).ports)).status).toBe("failed");
});
