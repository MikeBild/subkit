import { expect, test } from "bun:test";
import { PAUSE_MINUTES, exercise, expected, ids, judge } from "../cli/qa14520/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const journey = (id) => catalog.journeys.find((row) => row.id === id);
const suiteName = "launcher-qa14520-cli";

for (const [index, id] of ids.entries()) {
  test(`AC-${index + 1}/AC-5: ${id} is automated in the launcher suite that --only selects`, () => {
    expect(journey(id)?.status).toBe("automated");
    expect(journey(id).suite).toBe(suiteName);
    expect(journey(id).criteria).toEqual([expected[index]]);
    expect(journey(id).source.path).toBe("qa/cli/qa14520/cases.mjs");
    expect(selectedCases(catalog, suiteName, { kind: "main" }, [id])).toEqual([id]);
  });

  test(`Rules: ${id} journey text is English`, () => {
    expect(germanTextLines(JSON.stringify(journey(id), null, 1))).toEqual([]);
  });
}

test("Rules: the suite is a main launcher with a cleanup receipt and lists every case", () => {
  const suite = catalog.suites[suiteName];
  expect(suite.kind).toBe("launcher");
  expect(suite.command).toEqual(["bash", "qa/cli/qa14520/local.sh"]);
  expect(suite.cases).toEqual(ids);
  expect(suite.subjects).toContain("main");
  expect(suite.cleanupReceipt).toBe(true);
});

// ---- In-memory Engine, signed CLI, inbox and receivers behind the ports ----

function world(faults = {}) {
  let clock = Date.parse("2026-12-31T06:00:00.000Z");
  let sequence = 0;
  const uuid = () => `00000000-0000-4000-8000-${String(++sequence).padStart(12, "0")}`;
  const tick = () => new Date((clock += 10)).toISOString();
  const workflows = new Map();
  const executions = new Map();
  const subscriptions = new Map();
  const receivers = new Map();
  const claimed = [];
  const secrets = [];
  const inbox = [];
  const cursors = new Map();
  let pause = null;

  const send = (sub, event, target, extra = {}) => {
    const receiver = receivers.get(target);
    const data = faults.replayLosesEvent && extra.replay ? null : { execution_id: event.execution, workflow_id: event.workflow };
    receiver.rows.push({ at: tick(), status: receiver.status, body: { type: "execution.succeeded", data, ...extra } });
    const ok = receiver.status < 300;
    sub.history.push({ id: uuid(), event_id: event.id, event_type: "execution.succeeded", status: ok ? "success" : "retrying",
      attempt_number: 1, response_code: receiver.status, target_url: target, created_at: tick() });
  };
  const emit = (execution, workflow, failed) => {
    const event = { id: uuid(), execution, workflow };
    if (failed) {
      if (faults.pauseDropsEntries && pause) return;
      inbox.push({ id: inbox.length + 1, resource_id: execution, read: false });
      return;
    }
    for (const sub of subscriptions.values()) {
      if (!sub.active) continue;
      sub.events.set(event.id, event);
      send(sub, event, sub.target_url);
      if (faults.oldTargetKept && sub.previous) send(sub, event, sub.previous);
    }
  };
  const view = (sub) => ({ id: sub.id, active: sub.active, event_pattern: "execution.succeeded", target_url: sub.target_url });
  const newestFirst = (sub) => [...sub.history].reverse().map((row) => ({ ...row }));

  const probe = async (path, { as, method = "GET", body } = {}) => {
    const [base, search] = path.split("?");
    const query = new URLSearchParams(search);
    if (method === "POST" && base === "/v1/executions") {
      expect(as).toBe("owner");
      const id = uuid();
      const failed = workflows.get(body.workflow_id).steps[0].expression.startsWith("throw");
      executions.set(id, failed ? "failed" : "succeeded");
      emit(id, body.workflow_id, failed);
      return { status: 200, body: { execution_id: id } };
    }
    const execution = base.match(/^\/v1\/executions\/([^/]+)$/);
    if (execution) {
      expect(as).toBe("reader");
      return { status: 200, body: { status: executions.get(execution[1]) } };
    }
    if (base === "/v1/identity/me/notification-pause") {
      if (method === "GET") {
        expect(as).toBe("memberReader");
        return { status: 200, body: pause && !faults.pauseNotStored ? { paused: true, ...pause } : { paused: false, paused_at: null, until: null } };
      }
      expect(as).toBe("member");
      if (method === "DELETE" && !faults.resumeIgnored) pause = null;
      if (method === "PUT") pause = { paused_at: new Date(clock).toISOString(), until: new Date(clock + body.minutes * 60000).toISOString() };
      return { status: 200, body: {} };
    }
    if (base === "/v1/notifications/inbox/unread") {
      expect(as).toBe("member");
      for (const row of inbox) if (body.ids.includes(row.id)) row.read = false;
      return { status: 200, body: { unmarked: body.ids.length } };
    }
    if (base === "/v1/notifications/inbox") {
      expect(as).toBe("memberReader");
      const items = inbox.filter((row) => query.get("unread_only") !== "true" || !row.read).map((row) => ({ ...row }));
      return { status: 200, body: { items, unread_count: inbox.filter((row) => !row.read).length } };
    }
    const subscription = base.match(/^\/v1\/subscriptions\/([^/]+)(\/deliveries)?$/);
    if (!subscription) throw new Error(`unexpected probe ${method} ${path}`);
    const sub = subscriptions.get(subscription[1]);
    if (method === "PATCH") {
      expect(as).toBe("owner");
      sub.active = body.active;
      return { status: 200, body: view(sub) };
    }
    expect(as).toBe("reader");
    return { status: 200, body: subscription[2] ? { items: newestFirst(sub) } : view(sub) };
  };
  const request = async (path, { as, method = "GET", body } = {}) => {
    expect(as).toBe("owner");
    if (method === "POST" && path === "/v1/workflows") {
      const id = uuid();
      workflows.set(id, body);
      return { id, current_version_id: uuid() };
    }
    if (path.includes("/authority-preview")) return { digest: "sha256:manifest", suggested_bounds: { valid_from: "a", valid_until: "b" } };
    throw new Error(`unexpected HTTP ${method} ${path}`);
  };
  const out = (value, exit = 0, stderr = "") => ({ exit, stdout: typeof value === "string" ? value : JSON.stringify(value), stderr, calls: [] });
  const notificationsCli = (args, home) => {
    if (args[2] === "ack") {
      const rows = faults.ackIgnored ? [] : inbox.filter((row) => !row.read && row.id <= (cursors.get(home) ?? 0));
      for (const row of rows) row.read = true;
      if (faults.ackHidesEntries) inbox.splice(0, 1);
      return out({ acked: rows.length });
    }
    expect(args[2]).toBe("list");
    const since = args.includes("--all") ? 0 : (cursors.get(home) ?? 0);
    const rows = inbox.filter((row) => row.id > since && (!args.includes("--unread") || !row.read));
    cursors.set(home, rows.at(-1)?.id ?? since);
    return out(rows);
  };
  const cli = async (args, { as = "owner", home = as } = {}) => {
    const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
    if (args[0] === "notifications") {
      expect(as).toBe("member");
      return notificationsCli(args, home);
    }
    expect(as).toBe("owner");
    const [, verb, target, delivery] = args;
    if (verb === "create") {
      const sub = { id: uuid(), active: true, target_url: flag("--target-url"), history: [], events: new Map() };
      subscriptions.set(sub.id, sub);
      return out(view(sub));
    }
    const sub = subscriptions.get(target);
    if (verb === "deliveries") return out(newestFirst(sub));
    if (verb === "patch") {
      if (faults.patchRefused) return out("", 1, "error: forbidden");
      sub.previous = sub.target_url;
      sub.target_url = flag("--target-url");
      if (faults.patchDeactivates) sub.active = false;
      if (faults.historyRewritten) for (const row of sub.history) row.target_url = sub.target_url;
      if (faults.siblingRetargeted) for (const other of subscriptions.values()) other.target_url = sub.target_url;
      return out(view(sub));
    }
    expect(verb).toBe("replay");
    if (faults.replayRefused) return out("", 1, "error: not found");
    const row = sub.history.find((entry) => entry.id === delivery);
    const newest = faults.replaysOther ? sub.history[0] : row;
    for (let times = faults.replayTwice ? 2 : 1; times > 0; times--)
      send(sub, sub.events.get(newest.event_id), sub.target_url, { replay: true, original_delivery_id: newest.id });
    // The scheduled automatic retry of the failed attempt may land right after the replay.
    if (faults.automaticRetry) send(sub, sub.events.get(row.event_id), sub.target_url);
    if (faults.replayRewritesAttempt) row.status = "success";
    if (faults.replayTouchesSuccess) sub.history[0].attempt_number = 2;
    return out("replayed\n");
  };
  const ports = {
    cli, request, probe,
    session: async () => ({ id: "authority" }),
    now: () => new Date(clock).toISOString(),
    wait: async (ms) => { clock += ms; },
    execution: (id) => claimed.push(id),
    secret: () => { const value = `secret-${uuid()}`; secrets.push(value); return value; },
    receiver: async (name) => {
      const url = `http://127.0.0.1/${name}/events`;
      const receiver = { rows: [], status: 204 };
      receivers.set(url, receiver);
      return { url, answer: (status) => { receiver.status = status; }, deliveries: () => receiver.rows.map((row) => ({ ...row })) };
    },
  };
  return { ports, claimed, secrets, executions, subscriptions, pause: () => pause };
}

const verdict = async (index, faults) => judge(index, await exercise(index, world(faults).ports));
const fails = (index, faults, ...messages) => async () => {
  const result = await verdict(index, faults);
  expect(result.status).toBe("failed");
  for (const message of messages) expect(result.actual).toContain(message);
};

for (const [index, id] of ids.entries())
  test(`AC-${index + 1}: ${id} passes on a correct Engine, claims its runs and withholds secrets`, async () => {
    const state = world();
    const result = judge(index, await exercise(index, state.ports));
    expect(result.status, result.actual).toBe("passed");
    expect(state.claimed).toEqual([...state.executions.keys()]);
    for (const secret of state.secrets) expect(JSON.stringify(result)).not.toContain(secret);
    // Fixture subscriptions stop and the pause ends with the case.
    expect([...state.subscriptions.values()].some((row) => row.active)).toBe(false);
    expect(state.pause()).toBeNull();
  });

// ---- 1. Retarget ----

test("AC-1: a previous target that keeps receiving fails", fails(0, { oldTargetKept: true }, "the previous target got the events before and after the change [1,1] times instead of [1,0]"));
test("AC-1: rewritten targets of earlier deliveries fail", fails(0, { historyRewritten: true }, "the selected history changed the stored earlier deliveries"));
test("AC-1: a change that also moves the independent subscription fails", fails(0, { siblingRetargeted: true }, "the independent subscription changed", "the independent target got the events before and after the change [1,0] times"));
test("AC-1: a change that deactivates the subscription fails", fails(0, { patchDeactivates: true }, "after the change the selected subscription read as", "the replacement target got the events before and after the change [0,0] times"));
test("AC-1: a refused CLI patch fails", fails(0, { patchRefused: true }, "subscriptions patch --target-url exited 1: error: forbidden"));

// ---- 2. Notification inbox ----

test("AC-2: the pause reads back with its length and ends on resume", async () => {
  const { seen } = await verdict(1);
  expect(seen.pauseDuring).toEqual({ status: 200, paused: true, seconds: PAUSE_MINUTES * 60 });
  expect(seen.pauseAfter.paused).toBe(false);
});
test("AC-2: a pause that is not stored fails", fails(1, { pauseNotStored: true }, "during the pause the pause read as HTTP 200 paused false instead of true"));
test("AC-2: a resume that does not end the pause fails", fails(1, { resumeIgnored: true }, "after resuming the pause read as HTTP 200 paused true instead of false"));
test("AC-2: entries lost during the pause fail", fails(1, { pauseDropsEntries: true }, "the inbox never showed an entry for the events [2] over HTTP"));
test("AC-2: an acknowledgement that leaves entries unread fails", fails(1, { ackIgnored: true }, "after the acknowledgement the read markers over HTTP were [false,false,false]"));
test("AC-2: an acknowledgement that hides an entry fails", fails(1, { ackHidesEntries: true }, "the CLI listed the entries [2,3] as all entries after the acknowledgement instead of [1,2,3]"));

// ---- 3. Replay ----

test("AC-3: the automatic retry of the failed attempt does not count as a replay", async () => {
  const result = await verdict(2, { automaticRetry: true });
  expect(result.status, result.actual).toBe("passed");
});
test("AC-3: a replay without the original event fails", fails(2, { replayLosesEvent: true }, "instead of the original event"));
test("AC-3: a replay of another attempt fails", fails(2, { replaysOther: true }, "the replay names the delivery", "instead of a success for the selected event"));
test("AC-3: a replay delivered twice fails", fails(2, { replayTwice: true }, "the restored receiver got 2 replays instead of one"));
test("AC-3: a replay that rewrites the failed attempt fails", fails(2, { replayRewritesAttempt: true }, "the replay changed the stored attempts"));
test("AC-3: a replay that changes the successful attempt fails", fails(2, { replayTouchesSuccess: true }, "the replay changed the stored attempts"));
test("AC-3: a refused CLI replay fails", fails(2, { replayRefused: true }, "subscriptions replay exited 1: error: not found", "the restored receiver got 0 replays instead of one"));
