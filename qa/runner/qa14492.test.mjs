import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { DOCUMENT, MARKER, exercise, expected, ids, judge } from "../cli/qa14492/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const journey = (id) => catalog.journeys.find((row) => row.id === id);
const suiteName = "launcher-qa14492-cli";
const digest = (content) => createHash("sha256").update(content).digest("hex");

for (const [index, id] of ids.entries()) {
  test(`AC-${index + 1}/AC-4: ${id} is automated in the launcher suite that --only selects`, () => {
    expect(journey(id)?.status).toBe("automated");
    expect(journey(id).suite).toBe(suiteName);
    expect(journey(id).criteria).toEqual([expected[index]]);
    expect(journey(id).expected).toBe(expected[index]);
    expect(journey(id).source.path).toBe("qa/cli/qa14492/cases.mjs");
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
  expect(suite.command).toEqual(["bash", "qa/cli/qa14492/local.sh"]);
  expect(suite.cases).toEqual(ids);
  expect(suite.cleanupReceipt).toBe(true);
});

test("AC-2: the translated journey keeps its meaning", () => {
  const route = journey(ids[1]);
  expect(route.persona).toBe("CLI operator");
  expect(route.given).toBe("Temporary configuration and two isolated simulated HTTP engines; no real accounts or providers.");
  expect(route.channel).toBe("Signed Linux CLI and loopback HTTP");
});

// ---- In-memory Engine, simulated engines and receiver behind the ports ----

function world(faults = {}) {
  const keys = new Map();
  const executions = new Map();
  const disk = new Map();
  const received = [];
  const files = new Map();
  const claimed = [];
  let sequence = 0;
  let workflow = null;
  let connector = null;
  let sockets = 0;
  const next = (prefix) => `${prefix}_${++sequence}`;
  const run = (stdout, calls = [], exit = 0, stderr = "") => ({ exit, stdout, stderr, calls });
  // A key is accepted on a connection while it was valid when that connection authenticated (fault: cached).
  const allowed = (plaintext, connection) => {
    const key = [...keys.values()].find((row) => row.plaintext === plaintext);
    if (!key) return false;
    if (faults.connectionCachesAuth && connection.authenticated.has(plaintext)) return true;
    if (key.revoked_at) return false;
    connection.authenticated.add(plaintext);
    return true;
  };
  // Simulated CLI profiles for the route journey: HOME -> {active, profiles}.
  const homes = new Map();
  let simulated = null;

  const cli = async (args) => {
    const [group, verb, ...rest] = args;
    if (group === "apikeys" && verb === "create") {
      if (faults.createFails) return run("", [], 1, "forbidden");
      const id = next("key");
      const plaintext = `sk_synthetic_${id}`;
      keys.set(id, { id, name: rest[1], plaintext, revoked_at: null });
      return run(JSON.stringify({ id, name: rest[1], plaintext_key: plaintext }), [{ method: "POST", path: "/v1/identity/api-keys", status: 201 }]);
    }
    if (group === "apikeys" && verb === "revoke") {
      if (faults.revokeFails) return run("", [], 1, "not found");
      const target = faults.revokeHitsSibling ? [...keys.values()].find((row) => row.id !== rest[0]) : keys.get(rest[0]);
      if (!faults.revokeIgnored) target.revoked_at = "2026-12-24T00:00:00.000Z";
      return run("revoked\n", [{ method: "DELETE", path: `/v1/identity/api-keys/${rest[0]}`, status: 204 }]);
    }
    if (group === "workflows" && verb === "run") {
      const id = rest[0];
      const input = JSON.parse(rest[rest.indexOf("--input") + 1]);
      const pair = rest[rest.indexOf("--input-file") + 1];
      const [name, path] = [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)];
      const fid = next("fid");
      files.set(fid, faults.corruptUpload ? Buffer.from("other") : disk.get(path));
      if (!faults.dropFileInput) input[name] = { $file: fid };
      if (faults.markerReplaced) input.marker = "overwritten";
      const executionId = "00000000-0000-4000-8000-" + String(++sequence).padStart(12, "0");
      const bytes = input.document ? files.get(input.document.$file) : null;
      const document = bytes ? { size: bytes.length, sha256: digest(bytes), filename: "delivery-note.bin" } : null;
      if (faults.notMultipart) received.push({ method: "POST", path: "/intake", contentType: "application/json", multipart: false });
      else if (!faults.noDispatch)
        received.push({ method: "POST", path: "/intake", contentType: "multipart/form-data; boundary=x", multipart: true,
          document: faults.documentAsText ? JSON.stringify(input.document) : document, marker: input.marker ?? null, parts: ["document", "marker"] });
      executions.set(executionId, { status: faults.executionFails ? "failed" : "succeeded", workflow_id: id, input });
      return run(JSON.stringify({ execution_id: executionId, status: "succeeded" }), [
        { method: "POST", path: "/v1/files/inline", status: 201 },
        { method: "POST", path: "/v1/executions", status: 200 },
      ]);
    }
    throw new Error("unexpected CLI " + args.join(" "));
  };

  const isolatedCli = async (home, args) => {
    const state = homes.get(home) ?? { active: null, profiles: {} };
    homes.set(home, state);
    const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
    if (args[0] === "profile" && args[1] === "add") {
      state.profiles[option("--name")] = option("--engine-url");
      return run("added\n");
    }
    if (args[0] === "profile" && args[1] === "use") {
      state.active = args[2];
      return run("using\n");
    }
    if (args[0] === "health") {
      const override = option("--profile");
      let name = override ?? state.active;
      if (override && faults.profileIgnored) name = state.active;
      if (override && faults.profileSticks) state.active = override;
      const url = state.profiles[name];
      const label = Object.entries(simulated.urls).find(([, value]) => value === url)[0];
      const count = faults.splitRoute && override ? 3 : 6;
      for (let n = 0; n < count; n++) simulated.received.push({ engine: label, method: "GET", path: "/health" });
      if (faults.splitRoute && override) for (let n = 0; n < 3; n++) simulated.received.push({ engine: "primary", method: "GET", path: "/ready" });
      if (faults.healthFails && override) return run("", [], 1, "engine unreachable");
      return run(JSON.stringify({ health: { status: "ok" } }));
    }
    throw new Error("unexpected isolated CLI " + args.join(" "));
  };

  const poller = () => {
    const connection = { id: ++sockets, used: false, authenticated: new Set() };
    return {
      read: async (plaintext) => {
        const reused = connection.used;
        connection.used = true;
        if (faults.newSocketAfterRevoke && [...keys.values()].some((row) => row.revoked_at) && !connection.reconnected) {
          connection.id = ++sockets;
          connection.reconnected = true;
          return { status: allowed(plaintext, connection) ? 200 : 401, socket: connection.id, reused: false };
        }
        return { status: allowed(plaintext, connection) ? 200 : 401, socket: connection.id, reused };
      },
      close: () => {},
    };
  };

  const request = async (path, { method = "GET", body } = {}) => {
    if (path === "/v1/connectors" && method === "POST") return (connector = { id: next("con"), ...body });
    if (path === "/v1/workflows" && method === "POST") return (workflow = { id: next("wf"), current_version_id: next("ver"), ...body });
    if (path.includes("/authority-preview")) return { digest: "sha256:synthetic", suggested_bounds: {} };
    if (path === "/v1/identity/api-keys") return { items: [...keys.values()].map(({ plaintext, ...row }) => row) };
    if (path.startsWith("/v1/executions/")) return executions.get(path.slice("/v1/executions/".length));
    throw new Error("unexpected request " + method + " " + path);
  };

  const ports = {
    cli,
    isolatedCli,
    poller,
    request,
    session: async () => ({ id: "authority" }),
    engines: async (labels) => (simulated = { urls: Object.fromEntries(labels.map((label, at) => [label, `http://127.0.0.1:${40000 + at}`])), received: [], close: async () => {} }),
    home: () => next("home"),
    receiver: { url: "http://127.0.0.1:39999", received },
    file: (name, content) => {
      disk.set(name, content);
      return name;
    },
    digest,
    secret: () => {},
    execution: (id) => claimed.push(id),
  };
  return { ports, claimed, get connector() { return connector; }, get workflow() { return workflow; } };
}

const verdict = async (index, faults) => judge(index, await exercise(index, world(faults).ports));

test("AC-1: revocation that refuses the retained connection while the sibling keeps access passes", async () => {
  const result = await verdict(0);
  expect(result.status, result.actual).toBe("passed");
  expect(result.observation.after.map((row) => row.status)).toEqual([401, 401]);
  expect(result.observation.after.every((row) => row.reused && row.socket === result.observation.before[1].socket)).toBe(true);
  expect(result.observation.siblingAfter.status).toBe(200);
});

test("AC-1: a connection that keeps accepting the revoked key fails", async () => {
  const result = await verdict(0, { connectionCachesAuth: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("already connected client still polled 200,200");
});

test("AC-1: a revoke that also stops the sibling key fails", async () => {
  const result = await verdict(0, { revokeHitsSibling: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("sibling key polled 401");
});

test("AC-1: a revoke the Engine ignores fails on the polls and on the reader's inventory", async () => {
  const result = await verdict(0, { revokeIgnored: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("still polled 200,200");
  expect(result.actual).toContain("still lists the target key as active");
});

test("AC-1: reads after the revoke on a fresh connection do not count as the retained client", async () => {
  const result = await verdict(0, { newSocketAfterRevoke: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("did not use the connection that polled before it");
});

test("AC-1: a failing CLI revoke or key issuance fails with its exit code", async () => {
  expect((await verdict(0, { revokeFails: true })).actual).toContain("apikeys revoke failed (exit 1");
  expect((await verdict(0, { createFails: true })).actual).toContain("apikeys create for the target key failed (exit 1");
});

test("AC-2: one routed read to secondary and the next unqualified read to primary passes", async () => {
  const result = await verdict(1);
  expect(result.status, result.actual).toBe("passed");
  expect(new Set(result.observation.selected.received)).toEqual(new Set(["secondary"]));
  expect(new Set(result.observation.unqualified.received)).toEqual(new Set(["primary"]));
});

test("AC-2: an ignored --profile override fails", async () => {
  const result = await verdict(1, { profileIgnored: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("health --profile secondary reached primary");
});

test("AC-2: an override that becomes the active engine fails on the next unqualified read", async () => {
  const result = await verdict(1, { profileSticks: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("next unqualified health read reached secondary");
});

test("AC-2: a routed read that also reaches the original engine fails", async () => {
  const result = await verdict(1, { splitRoute: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("reached primary,secondary");
});

test("AC-2: a failing routed read fails with its exit code", async () => {
  const result = await verdict(1, { healthFails: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("exit 1");
});

test("AC-3: the local document as the multipart part with the marker beside it passes and claims the run", async () => {
  const state = world();
  const result = judge(2, await exercise(2, state.ports));
  expect(result.status, result.actual).toBe("passed");
  expect(state.claimed).toEqual([result.observation.run.executionId]);
  expect(result.observation.received[0].document.sha256).toBe(digest(DOCUMENT));
  expect(state.workflow.steps[0].multipart).toEqual([
    { name: "document", file: "${input.document}" },
    { name: "marker", value: "${input.marker}" },
  ]);
  expect(state.connector.base_url).toBe("http://127.0.0.1:39999");
});

test("AC-3: a marker that does not survive fails on the execution and the receiver", async () => {
  const result = await verdict(2, { markerReplaced: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain(`marker "overwritten" instead of ${MARKER}`);
  expect(result.actual).toContain(`part "marker" holds "overwritten"`);
});

test("AC-3: different bytes in the multipart part fail", async () => {
  const result = await verdict(2, { corruptUpload: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain('part "document" holds');
});

test("AC-3: a document sent as text instead of a file part fails", async () => {
  const result = await verdict(2, { documentAsText: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain('part "document" holds "');
});

test("AC-3: a non-multipart dispatch, no dispatch or a failed execution fails", async () => {
  expect((await verdict(2, { notMultipart: true })).actual).toContain("instead of a multipart body");
  expect((await verdict(2, { noDispatch: true })).actual).toContain("receiver got 0 dispatches");
  expect((await verdict(2, { executionFails: true })).actual).toContain("reads as failed");
});

test("AC-3: a run that drops the file input fails", async () => {
  const result = await verdict(2, { dropFileInput: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("instead of a file reference");
});
