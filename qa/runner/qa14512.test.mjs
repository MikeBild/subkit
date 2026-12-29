import { expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import {
  CHAT_SPACE,
  CHAT_TEXT,
  KNOWN_THREAD,
  MISSING_THREAD,
  REQUEST_ID,
  ROTATION_EXPECTED,
  chatFixture,
  countsOf,
  exercise,
  expected,
  ids,
  judge,
  signatureCheck,
} from "../cli/qa14512/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const journey = (id) => catalog.journeys.find((row) => row.id === id);
const suiteName = "launcher-qa14512-cli";

for (const [index, id] of ids.entries()) {
  test(`AC-${index + 1}/AC-5: ${id} is automated in the launcher suite that --only selects`, () => {
    expect(journey(id)?.status).toBe("automated");
    expect(journey(id).suite).toBe(suiteName);
    expect(journey(id).criteria).toEqual([expected[index]]);
    expect(journey(id).source.path).toBe("qa/cli/qa14512/cases.mjs");
    expect(selectedCases(catalog, suiteName, { kind: "main" }, [id])).toEqual([id]);
  });

  test(`Rules: ${id} journey text is English`, () => {
    expect(germanTextLines(JSON.stringify(journey(id), null, 1))).toEqual([]);
  });
}

test("Rules: the suite is a main launcher with a cleanup receipt and lists every case", () => {
  const suite = catalog.suites[suiteName];
  expect(suite.kind).toBe("launcher");
  expect(suite.command).toEqual(["bash", "qa/cli/qa14512/local.sh"]);
  expect(suite.cases).toEqual(ids);
  expect(suite.subjects).toContain("main");
  expect(suite.cleanupReceipt).toBe(true);
});

// ---- The Google Chat REST fixture follows spaces.messages.create ----

const post = (fixture, { token = "t", path = `/v1/${CHAT_SPACE}/messages`, query = {}, body }) =>
  fixture.handle({ method: "POST", path, query, authorization: `Bearer ${token}`, body: JSON.stringify(body) });

test("Fixture: a repeated requestId answers the first message without a second one", () => {
  const fixture = chatFixture("t");
  const first = post(fixture, { query: { requestId: "r" }, body: { text: "a" } });
  const second = post(fixture, { query: { requestId: "r" }, body: { text: "a" } });
  expect(first.status).toBe(200);
  expect(second.body).toEqual(first.body);
  expect(fixture.messages()).toHaveLength(1);
  expect(post(fixture, { query: { requestId: "other" }, body: { text: "a" } }).body.name).not.toBe(first.body.name);
});

test("Fixture: REPLY_MESSAGE_OR_FAIL to a missing thread is 404 NOT_FOUND, the fallback opens a thread", () => {
  const fixture = chatFixture("t");
  const strict = { messageReplyOption: "REPLY_MESSAGE_OR_FAIL" };
  const refused = post(fixture, { query: strict, body: { text: "a", thread: { name: MISSING_THREAD } } });
  expect(refused).toEqual({ status: 404, body: { error: { code: 404, status: "NOT_FOUND", message: "Thread not found." } } });
  expect(fixture.messages()).toEqual([]);
  expect(post(fixture, { query: strict, body: { text: "a", thread: { name: KNOWN_THREAD } } }).body.thread.name).toBe(KNOWN_THREAD);
  const fallback = post(fixture, {
    query: { messageReplyOption: "REPLY_MESSAGE_FALLBACK_TO_NEW_THREAD" },
    body: { text: "a", thread: { name: MISSING_THREAD } },
  });
  expect(fallback.body.thread.name).not.toBe(MISSING_THREAD);
});

test("Fixture: a wrong token, another space or no text are refused", () => {
  const fixture = chatFixture("t");
  expect(post(fixture, { token: "x", body: { text: "a" } }).status).toBe(401);
  expect(post(fixture, { path: "/v1/spaces/OTHER/messages", body: { text: "a" } }).status).toBe(404);
  expect(post(fixture, { body: {} }).status).toBe(400);
  expect(fixture.messages()).toEqual([]);
  expect(fixture.journal().map((row) => row.status)).toEqual([401, 404, 400]);
});

// ---- Standard Webhooks signatures ----

const sign = (secret, id, timestamp, raw) =>
  `v1,${createHmac("sha256", secret).update(`${id}.${timestamp}.${raw}`).digest("base64")}`;

test("Signature: each key is verified on its own over id.timestamp.body", () => {
  const raw = '{"type":"execution.succeeded"}';
  const delivery = (signature) => ({ headers: { id: "msg_1", timestamp: "1767052800", signature }, raw });
  const both = `${sign("a", "msg_1", "1767052800", raw)} ${sign("b", "msg_1", "1767052800", raw)}`;
  expect(signatureCheck(delivery(both), { current: "a", next: "b" })).toEqual({ count: 2, current: true, next: true });
  expect(signatureCheck(delivery(sign("b", "msg_1", "1767052800", raw)), { current: "a", next: "b" })).toEqual({
    count: 1,
    current: false,
    next: true,
  });
  const tampered = { headers: { id: "msg_1", timestamp: "1767052801", signature: both }, raw };
  expect(signatureCheck(tampered, { current: "a", next: "b" })).toEqual({ count: 2, current: false, next: false });
  expect(signatureCheck({ headers: {}, raw }, { current: "a" })).toEqual({ count: 0, current: false });
});

test("countsOf counts only the case's own events", () => {
  const rows = [{ event: "old" }, { event: "e1" }, { event: "e2" }, { event: "e2" }];
  expect(countsOf(rows, ["e1", "e2", "e3"])).toEqual([1, 2, 0]);
});

// ---- In-memory Engine, signed CLI, receivers and the Google Chat fixture behind the ports ----

function world(faults = {}) {
  let clock = Date.parse("2026-12-29T12:00:00.000Z");
  let sequence = 0;
  const uuid = () => `00000000-0000-4000-8000-${String(++sequence).padStart(12, "0")}`;
  const workflows = new Map();
  const connectors = new Map();
  const executions = new Map();
  const subscriptions = new Map();
  const receivers = new Map();
  const events = [];
  const claimed = [];
  const approvals = [];
  const fixtures = [];
  const tick = () => new Date((clock += 10)).toISOString();

  const deliver = (sub, event) => {
    const raw = JSON.stringify({ type: "execution.succeeded", data: { execution_id: event } });
    const id = `msg_${uuid()}`;
    const timestamp = String(Math.floor(clock / 1000));
    const keys = faults.overlapSignsOnlyCurrent ? [sub.secret] : [sub.secret, sub.rotating_secret].filter(Boolean);
    const signature = keys.map((key) => sign(key, id, timestamp, raw)).join(" ");
    const receiver = receivers.get(sub.target_url);
    receiver?.rows.push({ at: tick(), method: "POST", path: "/events", headers: { id, timestamp, signature }, raw, body: JSON.parse(raw) });
    sub.history.unshift({ id: uuid(), status: receiver ? "success" : "failed", response_code: receiver ? 204 : null });
  };
  const emit = (event) => {
    events.push(event);
    for (const sub of subscriptions.values()) {
      if (sub.active && (!sub.deleted || faults.deleteKeepsDelivering)) {
        if (faults.siblingStopsAfterDelete && sub.sibling && [...subscriptions.values()].some((row) => row.deleted)) continue;
        deliver(sub, event);
      }
    }
  };
  const run = (workflowId) => {
    const workflow = workflows.get(workflowId);
    const id = uuid();
    const step = workflow.definition.steps[0];
    let row;
    if (step.kind === "request") {
      const connector = connectors.get(step.connector_id);
      const query = { ...step.query };
      if (faults.dropRequestId) delete query.requestId;
      if (faults.dropReplyOption) delete query.messageReplyOption;
      const answer = connector.fixture.handle({
        method: step.method,
        path: new URL(connector.base_url).pathname + step.path,
        query,
        authorization: `Bearer ${connector.token}`,
        body: JSON.stringify(step.body),
      });
      const ok = answer.status < 300 || faults.failureReportedAsSuccess;
      row = {
        id,
        workflow_id: workflowId,
        status: ok ? "succeeded" : "failed",
        error: ok ? null : { code: "http_4xx" },
        steps: [
          {
            step_id: "send",
            status: ok ? "succeeded" : "failed",
            output_preview: ok ? (faults.outputWithoutMessage ? {} : answer.body) : null,
            error: ok ? null : { code: "http_4xx", message: `http ${answer.status}`, upstream_status: answer.status },
          },
        ],
      };
    } else {
      row = { id, workflow_id: workflowId, status: "succeeded", error: null, steps: [{ step_id: "report", status: "succeeded", output_preview: {} }] };
    }
    executions.set(id, row);
    if (row.status === "succeeded") emit(id);
    return row;
  };
  const view = (row) => ({ id: row.id, workflow_id: row.workflow_id, status: row.status, error: row.error });
  const subscriptionView = (sub) => ({ id: sub.id, active: sub.active, target_url: sub.target_url, event_pattern: "execution.succeeded" });
  const createSubscription = (target_url, secret) => {
    const sub = { id: uuid(), target_url, secret, rotating_secret: null, active: true, deleted: false, history: [], sibling: false };
    subscriptions.set(sub.id, sub);
    // A subscription may receive events of runs that finished before it existed.
    if (faults.backlog) for (const event of events) deliver(sub, event);
    return sub;
  };

  const probe = async (path, { as, method = "GET", body } = {}) => {
    const [base, search] = path.split("?");
    const query = new URLSearchParams(search);
    if (method === "POST" && base === "/v1/executions") {
      expect(as).toBe("owner");
      return { status: 200, body: { execution_id: run(body.workflow_id).id } };
    }
    const subscription = base.match(/^\/v1\/subscriptions\/([^/]+)(\/deliveries)?$/);
    if (subscription) {
      const sub = subscriptions.get(subscription[1]);
      const gone = !sub || (sub.deleted && !faults.deletedStillReadable);
      if (gone) return { status: 404, body: { code: "not_found", message: "Subscription not found" } };
      if (method === "PATCH") {
        expect(as).toBe("owner");
        if ("rotating_secret" in body) sub.rotating_secret = body.rotating_secret;
        if (body.secret && !faults.promotionKeepsOldKey) sub.secret = body.secret;
        if ("active" in body) sub.active = body.active;
        return { status: 200, body: subscriptionView(sub) };
      }
      expect(as).toBe("reader");
      if (subscription[2]) return { status: 200, body: { items: sub.history.map((row) => ({ ...row })) } };
      return { status: 200, body: subscriptionView(sub) };
    }
    expect(as).toBe("reader");
    if (base === "/v1/executions")
      return { status: 200, body: { items: [...executions.values()].filter((row) => row.workflow_id === query.get("workflow_id")).map(view) } };
    const steps = base.match(/^\/v1\/executions\/([^/]+)\/steps$/);
    if (steps) return { status: 200, body: { items: executions.get(steps[1]).steps } };
    const execution = base.match(/^\/v1\/executions\/([^/]+)$/);
    if (execution) {
      const row = executions.get(execution[1]);
      return row ? { status: 200, body: view(row) } : { status: 404, body: { code: "not_found" } };
    }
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
    if (method === "POST" && path === "/v1/connectors") {
      expect(body.template_slug).toBe("google-chat");
      const fixture = fixtures.find((row) => row.baseUrl === body.base_url);
      const connector = { id: uuid(), base_url: body.base_url, fixture: fixture.fixture, token: null };
      connectors.set(connector.id, connector);
      return { id: connector.id };
    }
    const credentials = path.match(/^\/v1\/connectors\/([^/]+)\/credentials$/);
    if (method === "POST" && credentials) {
      connectors.get(credentials[1]).token = faults.wrongToken ? "wrong" : body.token;
      return { ok: true };
    }
    throw new Error(`unexpected HTTP ${method} ${path}`);
  };
  const out = (stdout, exit = 0, stderr = "") => ({ exit, stdout, stderr, calls: [] });
  const cli = async (args, { as = "owner" } = {}) => {
    const [group, verb, target] = args;
    const flag = (name) => args[args.indexOf(name) + 1];
    if (group === "workflows" && verb === "run") {
      expect(as).toBe("owner");
      expect(flag("--environment")).toBe("dev");
      const row = run(target);
      return row.status === "succeeded"
        ? out(JSON.stringify({ execution_id: row.id, status: row.status }))
        : out("", 1, "error: execution failed");
    }
    if (group === "executions" && verb === "get") {
      expect(as).toBe("reader");
      return out(JSON.stringify(view(executions.get(target))));
    }
    expect(as).toBe("owner");
    if (group === "subscriptions" && verb === "create") {
      const sub = createSubscription(flag("--target-url"), flag("--secret"));
      if ([...subscriptions.values()].length === 2) sub.sibling = true;
      return out(JSON.stringify(subscriptionView(sub)));
    }
    if (group === "subscriptions" && verb === "delete") {
      const sub = subscriptions.get(target);
      if (faults.deleteRefused) return out("", 1, "error: forbidden");
      sub.deleted = true;
      return out(faults.deletePrintsNothing ? "" : "deleted\n");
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
    chat: async () => {
      const token = `token-${uuid()}`;
      const fixture = chatFixture(token);
      const baseUrl = `http://127.0.0.1:${fixtures.length + 1}/v1`;
      fixtures.push({ baseUrl, fixture });
      return { baseUrl, token, journal: fixture.journal, messages: fixture.messages };
    },
  };
  return { ports, claimed, approvals, executions, subscriptions, emit };
}

const verdict = async (index, faults) => judge(index, await exercise(index, world(faults).ports));

// ---- 1. Google Chat retry with one request ID ----

test("AC-1: two runs with one requestId receive the original message and one message persists", async () => {
  const state = world();
  const result = judge(0, await exercise(0, state.ports));
  expect(result.status, result.actual).toBe("passed");
  expect(state.approvals).toEqual([2]);
  expect(state.claimed).toEqual([...state.executions.keys()]);
  expect(result.seen.journal.map((row) => row.requestId)).toEqual([REQUEST_ID, REQUEST_ID]);
  expect(result.seen.messages).toEqual([expect.objectContaining({ text: CHAT_TEXT })]);
});

test("AC-1: an Engine that drops the requestId creates a second message and fails", async () => {
  const result = await verdict(0, { dropRequestId: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain(`the requests carried requestId [null,null] instead of ${REQUEST_ID} each time`);
  expect(result.actual).toContain("the Google Chat fixture holds 2 messages instead of exactly one");
});

test("AC-1: a step output that does not show the original message fails", async () => {
  const result = await verdict(0, { outputWithoutMessage: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("send step output does not name the original message spaces/QA-SPACE/messages/QA-1");
});

test("AC-1: requests without the connector's bearer token fail", async () => {
  const result = await verdict(0, { wrongToken: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("without the connector's bearer token");
  expect(result.actual).toContain("the Google Chat fixture holds 0 messages instead of exactly one");
});

// ---- 2. Strict reply to a missing thread ----

test("AC-2: the strict reply to a missing thread fails with 404 and no message, the known thread gets the reply", async () => {
  const state = world();
  const result = judge(1, await exercise(1, state.ports));
  expect(result.status, result.actual).toBe("passed");
  expect(state.approvals).toEqual([1, 1]);
  // The failed run printed no execution ID; the reader's history of the workflow found it, and it is claimed.
  expect(state.claimed).toEqual([...state.executions.keys()]);
  expect(result.seen.refusal.http.run).toBe("failed");
  expect(result.seen.reply.messages).toEqual([expect.objectContaining({ thread: { name: KNOWN_THREAD } })]);
});

test("AC-2: an Engine that drops messageReplyOption opens a thread and fails", async () => {
  const result = await verdict(1, { dropReplyOption: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain('the strict reply to the missing thread ended "succeeded" instead of failed');
  expect(result.actual).toContain("instead of one REPLY_MESSAGE_OR_FAIL request answered 404 NOT_FOUND");
  expect(result.actual).toContain("the refused reply created 1 messages");
});

test("AC-2: a provider 404 recorded as a succeeded execution fails", async () => {
  const result = await verdict(1, { failureReportedAsSuccess: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain('the strict reply to the missing thread ended "succeeded" instead of failed');
  expect(result.actual).toContain('the refused run\'s send step is "succeeded" instead of failed');
});

test("AC-2: a failed step that does not name the 404 fails", () => {
  const passing = {
    refusal: {
      start: { exit: 1, stderr: "", id: "r" },
      http: { run: "failed", error: { code: "boom" } },
      steps: { status: 200, items: [{ status: "failed", error: { code: "timeout" } }] },
      cli: { exit: 0, status: "failed" },
      journal: [{ messageReplyOption: "REPLY_MESSAGE_OR_FAIL", status: 404, reason: "NOT_FOUND", authenticated: true }],
      messages: [],
    },
    reply: {
      start: { exit: 0, stderr: "", id: "s" },
      http: { run: "succeeded" },
      steps: { status: 200, items: [{ status: "succeeded" }] },
      cli: { exit: 0, status: "succeeded" },
      journal: [
        { messageReplyOption: "REPLY_MESSAGE_OR_FAIL", status: 404, reason: "NOT_FOUND", authenticated: true },
        { messageReplyOption: "REPLY_MESSAGE_OR_FAIL", status: 200, authenticated: true },
      ],
      messages: [{ thread: { name: KNOWN_THREAD }, text: CHAT_TEXT }],
    },
  };
  const result = judge(1, passing);
  expect(result.status).toBe("failed");
  expect(result.actual).toMatch(/^the failed step does not name the provider's 404 NOT_FOUND/);
});

// ---- 3. Delete one subscription, keep the sibling ----

test("AC-3: the CLI delete ends deliveries to one receiver and the sibling gets every event", async () => {
  const state = world();
  const result = judge(2, await exercise(2, state.ports));
  expect(result.status, result.actual).toBe("passed");
  expect(result.seen.deletion.stdout).toBe("deleted");
  expect(result.seen.removedRead).toMatchObject({ status: 404, code: "not_found" });
  expect(result.seen.received.removed.map((row) => row.event)).toEqual([result.seen.events[0]]);
  expect(result.seen.received.sibling.map((row) => row.event)).toEqual(result.seen.events);
  // The sibling subscription stops after the case.
  expect([...state.subscriptions.values()].find((row) => row.sibling).active).toBe(false);
});

test("AC-3: events of runs before the case reach new receivers without changing the verdict", async () => {
  const state = world({ backlog: true });
  state.emit("earlier-run");
  const result = judge(2, await exercise(2, state.ports));
  expect(result.status, result.actual).toBe("passed");
  expect(result.seen.received.removed.map((row) => row.event)).toEqual(["earlier-run", result.seen.events[0]]);
});

test("AC-3: a deleted subscription that keeps delivering fails", async () => {
  const result = await verdict(2, { deleteKeepsDelivering: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("the removed receiver got the events produced after the delete 1 and 1 times instead of never");
  expect(result.actual).toContain("the removed receiver got 2 deliveries after the delete");
});

test("AC-3: a deleted subscription that still reads over HTTP fails", async () => {
  const result = await verdict(2, { deletedStillReadable: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toBe('HTTP GET of the deleted subscription answered 200 null instead of 404 not_found');
});

test("AC-3: a delete that also stops the sibling fails", async () => {
  const result = await verdict(2, { siblingStopsAfterDelete: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("the sibling receiver got the events produced after the delete 0 and 0 times instead of once each");
});

test("AC-3: a refused or silent CLI delete fails", async () => {
  expect((await verdict(2, { deleteRefused: true })).actual).toContain("subscriptions delete exited 1: error: forbidden");
  expect((await verdict(2, { deletePrintsNothing: true })).actual).toContain('subscriptions delete printed "" instead of deleted');
});

// ---- 4. Overlapping signing keys ----

test("AC-4: the receiver verifies the current key, both keys during overlap and the promoted key afterward", async () => {
  const state = world();
  const result = judge(3, await exercise(3, state.ports));
  expect(result.status, result.actual).toBe("passed");
  expect(result.seen.signatures).toEqual(ROTATION_EXPECTED);
  expect(result.seen.patches.map((row) => row.status)).toEqual([200, 200]);
  expect([...state.subscriptions.values()][0].active).toBe(false);
});

test("AC-4: an overlap signed with only the current key fails", async () => {
  const result = await verdict(3, { overlapSignsOnlyCurrent: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toBe(
    "the overlap envelope carried 1 signature(s), current key verifies, next key does not verify; expected 2 signature(s) verifying both keys",
  );
});

test("AC-4: a promotion that keeps signing with the old key fails", async () => {
  const result = await verdict(3, { promotionKeepsOldKey: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toBe(
    "the after envelope carried 1 signature(s), current key verifies, next key does not verify; expected 1 signature(s) verifying just the promoted key",
  );
});

test("AC-4: a receipt never holds a signing secret", async () => {
  const state = world();
  const secrets = [];
  const ports = { ...state.ports, secret: () => { const value = state.ports.secret(); secrets.push(value); return value; } };
  const result = judge(3, await exercise(3, ports));
  expect(result.status, result.actual).toBe("passed");
  expect(secrets).toHaveLength(2);
  for (const secret of secrets) expect(JSON.stringify(result)).not.toContain(secret);
});
