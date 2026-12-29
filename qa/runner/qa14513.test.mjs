import { expect, test } from "bun:test";
import { PAGE_SIZE, countsOf, exercise, expected, ids, judge, offsetsFor } from "../cli/qa14513/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const journey = (id) => catalog.journeys.find((row) => row.id === id);
const suiteName = "launcher-qa14513-cli";

for (const [index, id] of ids.entries()) {
  test(`AC-${index + 1}/AC-3: ${id} is automated in the launcher suite that --only selects`, () => {
    expect(journey(id)?.status).toBe("automated");
    expect(journey(id).suite).toBe(suiteName);
    expect(journey(id).criteria).toEqual([expected[index]]);
    expect(journey(id).source.path).toBe("qa/cli/qa14513/cases.mjs");
    expect(selectedCases(catalog, suiteName, { kind: "main" }, [id])).toEqual([id]);
  });

  test(`Rules: ${id} journey text is English`, () => {
    expect(germanTextLines(JSON.stringify(journey(id), null, 1))).toEqual([]);
  });
}

test("Rules: the suite is a main launcher with a cleanup receipt and lists every case", () => {
  const suite = catalog.suites[suiteName];
  expect(suite.kind).toBe("launcher");
  expect(suite.command).toEqual(["bash", "qa/cli/qa14513/local.sh"]);
  expect(suite.cases).toEqual(ids);
  expect(suite.subjects).toContain("main");
  expect(suite.cleanupReceipt).toBe(true);
});

test("offsetsFor pages by two and ends with the offset right after the end", () => {
  expect(PAGE_SIZE).toBe(2);
  expect(offsetsFor(3)).toEqual([0, 2, 3]);
  expect(offsetsFor(4)).toEqual([0, 2, 4]);
  expect(offsetsFor(0)).toEqual([0]);
});

test("countsOf counts only the case's own events", () => {
  const rows = [{ event: "old" }, { event: "e1" }, { event: "e2" }, { event: "e2" }];
  expect(countsOf(rows, ["e1", "e2", "e3"])).toEqual([1, 2, 0]);
});

// ---- In-memory Engine, signed CLI and receivers behind the ports ----

function world(faults = {}) {
  let clock = Date.parse("2026-12-29T12:00:00.000Z");
  let sequence = 0;
  const uuid = () => `00000000-0000-4000-8000-${String(++sequence).padStart(12, "0")}`;
  const workflows = new Map();
  const subscriptions = new Map();
  const receivers = new Map();
  const events = [];
  const claimed = [];
  const approvals = [];
  const tick = () => new Date((clock += 10)).toISOString();

  const deliver = (sub, event) => {
    const raw = JSON.stringify({ type: "execution.succeeded", data: { execution_id: event } });
    const receiver = receivers.get(sub.target_url);
    const at = tick();
    receiver?.rows.push({ at, method: "POST", path: "/events", headers: { id: `msg_${uuid()}`, timestamp: "0", signature: "v1,x" }, raw, body: JSON.parse(raw) });
    sub.history.push({ id: uuid(), status: receiver ? "success" : "failed", response_code: receiver ? 204 : null, created_at: at });
  };
  const emit = (event) => {
    events.push(event);
    for (const sub of subscriptions.values()) {
      const delivering = sub.active || (faults.pauseIgnored && sub.paused);
      if (!delivering) {
        sub.missed.push(event);
        continue;
      }
      deliver(sub, event);
      if (faults.duplicateDelivery) deliver(sub, event);
    }
  };
  // Newest first, like the documented `GET /v1/subscriptions/{id}/deliveries`.
  const newestFirst = (sub) => (faults.oldestFirst ? [...sub.history] : [...sub.history].reverse()).map((row) => ({ ...row }));
  const subscriptionView = (sub) => ({ id: sub.id, active: sub.active, target_url: sub.target_url, event_pattern: "execution.succeeded" });
  const createSubscription = (target_url, secret) => {
    const sub = { id: uuid(), target_url, secret, active: true, paused: false, history: [], missed: [] };
    subscriptions.set(sub.id, sub);
    // A subscription may receive events of runs that finished before it existed.
    if (faults.backlog) for (const event of events) deliver(sub, event);
    return sub;
  };
  const setActive = (sub, active) => {
    if (active && faults.resumeIgnored) return subscriptionView(sub);
    sub.active = active;
    sub.paused = !active;
    if (active && faults.resumeBackfills) for (const event of sub.missed.splice(0)) deliver(sub, event);
    return subscriptionView(sub);
  };

  const probe = async (path, { as, method = "GET", body } = {}) => {
    const [base, search] = path.split("?");
    const query = new URLSearchParams(search);
    if (method === "POST" && base === "/v1/executions") {
      expect(as).toBe("owner");
      const id = uuid();
      emit(id);
      return { status: 200, body: { execution_id: id } };
    }
    const subscription = base.match(/^\/v1\/subscriptions\/([^/]+)(\/deliveries)?$/);
    if (subscription) {
      const sub = subscriptions.get(subscription[1]);
      if (!sub) return { status: 404, body: { code: "not_found", message: "Subscription not found" } };
      if (method === "PATCH") {
        expect(as).toBe("owner");
        sub.active = body.active;
        return { status: 200, body: subscriptionView(sub) };
      }
      expect(as).toBe("reader");
      if (subscription[2]) {
        const limit = Number(query.get("limit") ?? 50);
        return { status: 200, body: { items: newestFirst(sub).slice(0, limit) } };
      }
      const view = subscriptionView(sub);
      return { status: 200, body: faults.httpStateStale ? { ...view, active: true } : view };
    }
    expect(as).toBe("reader");
    const execution = base.match(/^\/v1\/executions\/([^/]+)$/);
    if (execution) return { status: 200, body: { id: execution[1], status: "succeeded" } };
    throw new Error(`unexpected probe ${method} ${path}`);
  };
  const request = async (path, { as, method = "GET", body } = {}) => {
    expect(as).toBe("owner");
    if (method === "POST" && path === "/v1/workflows") {
      const workflow = { id: uuid(), current_version_id: uuid(), definition: body };
      workflows.set(workflow.id, workflow);
      return { id: workflow.id, current_version_id: workflow.current_version_id };
    }
    if (path.includes("/authority-preview")) return { digest: "sha256:manifest", suggested_bounds: { valid_from: "a", valid_until: "b" } };
    throw new Error(`unexpected HTTP ${method} ${path}`);
  };
  const out = (stdout, exit = 0, stderr = "") => ({ exit, stdout, stderr, calls: [] });
  const cli = async (args, { as = "owner" } = {}) => {
    const [group, verb, target] = args;
    const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
    expect(as).toBe("owner");
    expect(group).toBe("subscriptions");
    if (verb === "create") return out(JSON.stringify(subscriptionView(createSubscription(flag("--target-url"), flag("--secret")))));
    const sub = subscriptions.get(target);
    if (verb === "deliveries") {
      if (faults.pagingFlagsRejected) return out("", 1, 'error: unknown option "--offset"');
      expect(args).toContain("--json");
      const limit = faults.limitIgnored ? Infinity : Number(flag("--limit") ?? 50);
      let offset = faults.offsetIgnored ? 0 : Number(flag("--offset") ?? 0);
      if (faults.offsetOffByOne && offset > 0) offset += 1;
      return out(JSON.stringify(newestFirst(sub).slice(offset, offset + limit)));
    }
    if (verb === "patch") {
      if (faults.patchRefused) return out("", 1, "error: forbidden");
      expect(flag("--active")).toMatch(/^(true|false)$/);
      return out(JSON.stringify(setActive(sub, flag("--active") === "true")));
    }
    throw new Error(`unexpected CLI ${args.join(" ")}`);
  };
  const ports = {
    cli,
    request,
    probe,
    session: async (path, { body }) => {
      approvals.push(body.max_runs);
      return { id: "authority" };
    },
    principals: { owner: "owner", ownerKey: "key", reader: "reader" },
    now: () => new Date(clock).toISOString(),
    wait: async (ms) => {
      clock += ms;
    },
    execution: (executionId) => claimed.push(executionId),
    secret: () => `secret-${uuid()}`,
    receiver: async (name) => {
      const url = `http://127.0.0.1/${name}/events`;
      const rows = [];
      receivers.set(url, { rows });
      return { url, deliveries: () => rows.map((row) => ({ ...row })) };
    },
  };
  return { ports, claimed, approvals, subscriptions, emit, events };
}

const verdict = async (index, faults) => judge(index, await exercise(index, world(faults).ports));

// ---- 1. Paging delivery history newest first ----

test("AC-1: three confirmed deliveries page as two, one and none, newest first, matching the HTTP history", async () => {
  const state = world();
  const result = judge(0, await exercise(0, state.ports));
  expect(result.status, result.actual).toBe("passed");
  expect(state.approvals).toEqual([3]);
  expect(state.claimed).toEqual(state.events);
  const { pages, produced, history } = result.seen;
  expect(pages.map((page) => [page.offset, page.rows.length])).toEqual([
    [0, 2],
    [2, 1],
    [3, 0],
  ]);
  expect(pages.flatMap((page) => page.rows.map((row) => row.id))).toEqual(produced.map((step) => step.added[0]).reverse());
  expect(history.items).toHaveLength(3);
  // The subscription stops after the case.
  expect([...state.subscriptions.values()][0].active).toBe(false);
});

test("AC-1: deliveries of runs before the subscription existed keep the verdict and are paged too", async () => {
  const state = world({ backlog: true });
  state.emit("earlier-run");
  const result = judge(0, await exercise(0, state.ports));
  expect(result.status, result.actual).toBe("passed");
  expect(result.seen.pages.map((page) => [page.offset, page.rows.length])).toEqual([
    [0, 2],
    [2, 2],
    [4, 0],
  ]);
});

test("AC-1: a history listed oldest first fails", async () => {
  const result = await verdict(0, { oldestFirst: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("the reader's HTTP delivery history does not list the three deliveries newest first");
  expect(result.actual).toContain("the CLI pages are not newest first");
});

test("AC-1: an offset that skips a delivery leaves a gap and fails", async () => {
  const result = await verdict(0, { offsetOffByOne: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("the CLI pages list the delivery of event 1 0 times instead of exactly once");
  expect(result.actual).toContain("hold [2,0,0] deliveries instead of [2,1,0]");
});

test("AC-1: an ignored offset repeats deliveries and the page after the end is not empty", async () => {
  const result = await verdict(0, { offsetIgnored: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("the page after the end (offset 3) lists");
  expect(result.actual).toContain("the CLI pages list the delivery of event 3 3 times instead of exactly once");
});

test("AC-1: an ignored limit returns pages larger than two and fails", async () => {
  const result = await verdict(0, { limitIgnored: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("the page at offset 0 holds 3 deliveries instead of at most 2");
});

test("AC-1: a CLI that refuses the paging flags fails with its exit and message", async () => {
  const result = await verdict(0, { pagingFlagsRejected: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain('subscriptions deliveries --limit 2 --offset 0 --json exited 1 without a JSON list: error: unknown option "--offset"');
});

test("AC-1: an event delivered twice fails", async () => {
  const result = await verdict(0, { duplicateDelivery: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("the receiver got the three events [2,2,2] times instead of once each");
  expect(result.actual).toContain("the HTTP delivery history gained 2 confirmed rows for event 1 instead of one");
});

// ---- 2. Pause and resume without backfill ----

test("AC-2: the CLI pause suppresses the control event, the resume delivers the third without replay", async () => {
  const state = world();
  const result = judge(1, await exercise(1, state.ports));
  expect(result.status, result.actual).toBe("passed");
  expect(state.approvals).toEqual([3]);
  const { received, events, switches } = result.seen;
  expect(countsOf(received.paused, events)).toEqual([1, 0, 1]);
  expect(countsOf(received.control, events)).toEqual([1, 1, 1]);
  expect(switches.map((row) => [row.cli, row.http.active])).toEqual([
    [false, false],
    [true, true],
  ]);
  // Both fixture subscriptions stop after the case.
  expect([...state.subscriptions.values()].map((row) => row.active)).toEqual([false, false]);
});

test("AC-2: events of runs before the subscriptions existed keep the verdict", async () => {
  const state = world({ backlog: true });
  state.emit("earlier-run");
  const result = judge(1, await exercise(1, state.ports));
  expect(result.status, result.actual).toBe("passed");
});

test("AC-2: a pause that keeps delivering fails", async () => {
  const result = await verdict(1, { pauseIgnored: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("the paused subscription received the control event 1 times instead of never");
  expect(result.actual).toContain("the paused receiver got 1 deliveries while the subscription was paused");
  expect(result.actual).toContain("while paused the reader's HTTP delivery history grew from 1 to 2 rows");
});

test("AC-2: a resume that replays the paused event fails", async () => {
  const result = await verdict(1, { resumeBackfills: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("the paused subscription received the control event 1 times instead of never");
  expect(result.actual).toContain("after resuming the reader's HTTP delivery history grew from 1 to 3 rows instead of by the one new delivery");
  expect(result.actual).not.toContain("while the subscription was paused");
});

test("AC-2: a resume that does not restore delivery fails", async () => {
  const result = await verdict(1, { resumeIgnored: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("the CLI resume printed active false instead of true");
  expect(result.actual).toContain("after resuming the subscription got the third event 0 times instead of once");
});

test("AC-2: a refused CLI patch fails", async () => {
  const result = await verdict(1, { patchRefused: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("the CLI pause (subscriptions patch --active false) exited 1: error: forbidden");
});

test("AC-2: an HTTP readback that disagrees with the CLI pause fails", async () => {
  const result = await verdict(1, { httpStateStale: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toBe("after the CLI pause the reader's HTTP GET showed HTTP 200 active true instead of false");
});

test("AC-2: a receipt never holds a signing secret", async () => {
  const state = world();
  const secrets = [];
  const ports = { ...state.ports, secret: () => { const value = state.ports.secret(); secrets.push(value); return value; } };
  const result = judge(1, await exercise(1, ports));
  expect(result.status, result.actual).toBe("passed");
  expect(secrets).toHaveLength(2);
  for (const secret of secrets) expect(JSON.stringify(result)).not.toContain(secret);
});
