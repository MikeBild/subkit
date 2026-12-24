import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import type { TakeoverFrame } from "@shared/device/takeover.ts";
import {
  createTakeoverKeys,
  createTakeoverSeal,
  packTakeoverFrame,
  unpackTakeoverFrame,
} from "@shared/device/takeover-seal.ts";
import { createSseParser, type SseFrame } from "@shared/sse.ts";
import { and, desc, eq } from "drizzle-orm";
import { createConversation } from "../../conversations/service/index.ts";
import {
  deviceCommands,
  events,
  executions,
  sessions,
  taskRuns,
  tasks,
  users,
} from "../../db/schema/index.ts";
import { builtinRoleId } from "../../rbac/roles.ts";
import { testEnv } from "../../test-helpers/determinism/env.ts";
import { createDeterministicUuidFactory } from "../../test-helpers/determinism/ids.ts";
import {
  call,
  command,
  enroll,
  harness,
  type Runner,
  setUpDeviceRunner,
  tearDownDeviceRunner,
} from "./device-runner-fixtures.ts";
import { browserSessionHeaders } from "./setup.ts";

const nextUuid = createDeterministicUuidFactory(0x7a6e);

const originalMasterKey = testEnv.MASTER_KEY;
const PASSWORD = "dummy-takeover-password";
const image: TakeoverFrame = {
  seq: 1,
  width: 1280,
  height: 600,
  url: "https://shop.example/login",
  jpeg: new Uint8Array([1, 2, 3]),
};

let runner: Runner;
let session: Record<string, string>;

beforeAll(async () => {
  testEnv.MASTER_KEY = originalMasterKey ?? "a".repeat(64);
  await setUpDeviceRunner("device_takeover");
  runner = await enroll("MacBook (Anna)");
  session = {
    ...(await browserSessionHeaders(harness.server, harness.server.userId)),
    "x-subkit-client": "cockpit",
  };
}, 120_000);

afterAll(async () => {
  if (originalMasterKey === undefined) delete testEnv.MASTER_KEY;
  await tearDownDeviceRunner();
}, 30_000);

async function waitingHandover(state: "claimed" | "done" = "claimed") {
  const { conversation } = await createConversation(
    { tenant_id: harness.server.tenantId, actor_id: harness.server.userId },
    harness.server.db,
  );
  const command_id = createHash("sha256").update(nextUuid()).digest("hex");
  await harness.server.db.insert(deviceCommands).values({
    id: command_id,
    tenant_id: harness.server.tenantId,
    device_id: runner.device_id,
    conversation_id: conversation.id,
    step_id: nextUuid(),
    kind: "browser.handover",
    effect: "read",
    args: { reason: "sign_in" },
    state,
    generation: 0,
    deadline_at: new Date(Date.now() + 600_000), // allow-wall-clock: the engine compares it with the live clock
    claimed_at: new Date(), // allow-wall-clock: the engine compares it with the live clock
    ...(state === "done" ? { finished_at: new Date(), result: { status: "done" } } : {}), // allow-wall-clock: the engine compares it with the live clock
  });
  return { conversation_id: conversation.id, command_id };
}

const url = (conversation_id: string, rest = "") =>
  `${harness.server.baseUrl}/v1/conversations/${conversation_id}/takeover${rest}`;

async function join(conversation_id: string, headers: Record<string, string>, key: string) {
  return fetch(url(conversation_id), {
    method: "POST",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify({ public_key: key }),
  });
}

function sse(response: Response) {
  const reader = response.body?.getReader();
  const decoder = new TextDecoder();
  const parse = createSseParser();
  const ready: SseFrame[] = [];
  return {
    async next(event: string): Promise<Record<string, string>> {
      while (true) {
        const found = ready.findIndex((frame) => frame.event === event);
        if (found >= 0) return JSON.parse(ready.splice(found, 1)[0]?.data ?? "{}");
        const read = await reader?.read();
        if (!read || read.done) throw new Error(`the stream ended before ${event}`);
        ready.push(...parse(decoder.decode(read.value, { stream: true })));
      }
    },
    close: () => reader?.cancel(),
  };
}

async function deviceStream() {
  const response = await fetch(`${harness.server.baseUrl}/v1/device-runner/stream`, {
    headers: { authorization: `Bearer ${runner.token}`, accept: "text/event-stream" },
  });
  expect(response.status).toBe(200);
  return sse(response);
}

async function inWorkflowRun(command_id: string) {
  const [run] = await harness.server.db
    .insert(executions)
    .values({
      tenant_id: harness.server.tenantId,
      status: "running",
      source_kind: "draft",
      request_source: "test",
      execution_mode: "dev",
    })
    .returning({ id: executions.id });
  if (!run) throw new Error("no run");
  await harness.server.db
    .update(deviceCommands)
    .set({ execution_id: run.id, task_run_id: null })
    .where(eq(deviceCommands.id, command_id));
}

describe("a workflow handover that starts to wait", () => {
  test("reaches the open Cockpit stream at once, although attention was read just before", async () => {
    const device = await enroll("MacBook (Ben)");
    const attention_id = `device_handover:${device.device_id}`;
    const attention = async () => {
      const response = await fetch(`${harness.server.baseUrl}/v1/attention`, { headers: session });
      expect(response.status).toBe(200);
      const { items } = (await response.json()) as { items: { id: string }[] };
      return items.map((item) => item.id);
    };
    const opened = await fetch(`${harness.server.baseUrl}/v1/cockpit/events/stream`, {
      headers: session,
    });
    expect(opened.status).toBe(200);
    const stream = sse(opened);
    await stream.next("hello");
    const { id } = await command(device, "browser.handover");
    await inWorkflowRun(id);
    expect(await attention()).not.toContain(attention_id);

    const claimed = await call(device, "POST", `/v1/device-runner/commands/${id}/claim`, {});
    expect(claimed.status).toBe(200);

    expect(await stream.next("device.handover_waiting")).toMatchObject({
      attention_id,
      device_id: device.device_id,
    });
    expect(await attention()).toContain(attention_id);
    await stream.close();
  }, 15_000);

  test("an ordinary browser step does not wake anyone", async () => {
    const device = await enroll("MacBook (Cleo)");
    const { id } = await command(device, "browser.open");
    await call(device, "POST", `/v1/device-runner/commands/${id}/claim`, {});
    const rows = await harness.server.db
      .select({ payload: events.payload })
      .from(events)
      .where(
        and(
          eq(events.tenant_id, harness.server.tenantId),
          eq(events.type, "device.handover_waiting"),
        ),
      );
    expect(JSON.stringify(rows)).not.toContain(id);
  });
});

describe("takeover from the web Cockpit", () => {
  test("image and input travel sealed, and handing back reaches the device", async () => {
    const { conversation_id, command_id } = await waitingHandover();
    const device = await deviceStream();
    const keys = await createTakeoverKeys();
    const joined = await join(conversation_id, session, keys.public_key);
    expect(joined.status).toBe(200);
    const { viewer_id } = (await joined.json()) as { viewer_id: string };
    const offered = await device.next("takeover.viewer");
    expect(offered).toEqual({ command_id, viewer_id, public_key: keys.public_key });

    const deviceKeys = await createTakeoverKeys();
    const shared = { command_id, viewer_id };
    const deviceSeal = await createTakeoverSeal({
      ...shared,
      side: "device",
      keys: deviceKeys,
      peer_public_key: keys.public_key,
    });
    const viewerSeal = await createTakeoverSeal({
      ...shared,
      side: "viewer",
      keys,
      peer_public_key: deviceKeys.public_key,
    });
    const path = `/v1/device-runner/commands/${command_id}/takeover`;
    const accepted = await call(runner, "POST", path, {
      viewer_id,
      public_key: deviceKeys.public_key,
    });
    expect(accepted.status).toBe(200);
    const sent = await fetch(`${harness.server.baseUrl}${path}/${viewer_id}/frame`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${runner.token}`,
        "content-type": "application/octet-stream",
      },
      body: (await deviceSeal.seal(packTakeoverFrame(image))).slice(),
    });
    expect(sent.status).toBe(200);

    const watching = await fetch(url(conversation_id, `/${viewer_id}/stream`), {
      headers: session,
    });
    expect(watching.status).toBe(200);
    const viewer = sse(watching);
    expect(await viewer.next("device_key")).toEqual({ public_key: deviceKeys.public_key });
    const { sealed } = await viewer.next("frame");
    const opened = await viewerSeal.open(new Uint8Array(Buffer.from(sealed ?? "", "base64")));
    expect(opened && unpackTakeoverFrame(opened)).toEqual(image);

    const message = await viewerSeal.seal(
      new TextEncoder().encode(JSON.stringify([{ type: "text", text: PASSWORD }])),
    );
    const typed = await fetch(url(conversation_id, `/${viewer_id}/input`), {
      method: "POST",
      headers: { ...session, "content-type": "application/octet-stream" },
      body: message.slice(),
    });
    expect(typed.status).toBe(200);
    const relayed = await device.next("takeover.input");
    const raw = Buffer.from(relayed.sealed ?? "", "base64");
    expect(raw.toString("latin1")).not.toContain(PASSWORD);
    const text = await deviceSeal.open(new Uint8Array(raw));
    expect(new TextDecoder().decode(text ?? new Uint8Array())).toContain(PASSWORD);
    const [row] = await harness.server.db
      .select()
      .from(deviceCommands)
      .where(
        and(
          eq(deviceCommands.tenant_id, harness.server.tenantId),
          eq(deviceCommands.id, command_id),
        ),
      );
    expect(JSON.stringify(row)).not.toContain(PASSWORD);

    const back = await fetch(url(conversation_id, "/hand-back"), {
      method: "POST",
      headers: session,
    });
    expect(back.status).toBe(200);
    expect(await device.next("takeover.hand_back")).toEqual({ command_id });
    const result = await call(runner, "POST", `/v1/device-runner/commands/${command_id}/result`, {
      status: "done",
      output: { handed_back: true },
      evidence: {},
    });
    expect(result.status).toBe(200);
    expect(await viewer.next("ended")).toEqual({});
    expect((await join(conversation_id, session, keys.public_key)).status).toBe(404);
    await device.close();
  });

  test("an API key, another client and a finished takeover get no page", async () => {
    const { public_key } = await createTakeoverKeys();
    const open = await waitingHandover();
    const key = await join(
      open.conversation_id,
      { authorization: `Bearer ${harness.server.apiKey}`, "x-subkit-client": "cockpit" },
      public_key,
    );
    expect(key.status).toBe(403);
    const { "x-subkit-client": _, ...plain } = session;
    expect((await join(open.conversation_id, plain, public_key)).status).toBe(403);
    const finished = await waitingHandover("done");
    expect((await join(finished.conversation_id, session, public_key)).status).toBe(404);
  });

  test("another person of the workspace gets no page, and cannot hand back", async () => {
    const { conversation_id } = await waitingHandover();
    const [other] = await harness.server.db
      .insert(users)
      .values({
        tenant_id: harness.server.tenantId,
        email: `${nextUuid()}@example.test`,
        role_id: await builtinRoleId(harness.server.db, "member"),
      })
      .returning({ id: users.id });
    const stranger = {
      ...(await browserSessionHeaders(harness.server, String(other?.id))),
      "x-subkit-client": "cockpit",
    };
    const { public_key } = await createTakeoverKeys();
    const answers = [
      await join(conversation_id, stranger, public_key),
      await fetch(url(conversation_id, "/hand-back"), { method: "POST", headers: stranger }),
      await fetch(url(conversation_id, `/${nextUuid()}/stream`), { headers: stranger }),
    ];
    expect(answers.map((answer) => answer.status)).toEqual([404, 404, 404]);
  });

  test("input without a declared length is still limited", async () => {
    const { conversation_id } = await waitingHandover();
    let sent = 0;
    const answer = await fetch(url(conversation_id, `/${nextUuid()}/input`), {
      method: "POST",
      headers: { ...session, "content-type": "application/octet-stream" },
      body: new ReadableStream({
        pull(controller) {
          sent += 1;
          if (sent > 64) controller.close();
          else controller.enqueue(new Uint8Array(64 * 1024));
        },
      }),
    });
    expect(answer.status).toBe(413);
  });

  test("a task's handover is taken over in the conversation of its run", async () => {
    const { conversation_id, command_id } = await waitingHandover();
    const { tenantId, userId, db } = harness.server;
    const fingerprint = "a".repeat(64);
    const [task] = await db
      .insert(tasks)
      .values({
        locale: "en",
        tenant_id: tenantId,
        name: `takeover-${command_id.slice(0, 8)}`,
        owner_id: userId,
        goal: "goal",
        done_when: "done",
        plan: {},
        bindings: { workflow_ids: [], connector_ids: [], skill_slugs: [], web_search: false },
        environment: "dev",
        fingerprint,
        description_source: "human",
        category_source: "human",
      })
      .returning();
    const [run] = await db
      .insert(taskRuns)
      .values({
        tenant_id: tenantId,
        task_id: String(task?.id),
        task_revision: 1,
        fingerprint,
        trigger: "manual",
        state: "running",
        deadline_at: new Date(Date.now() + 600_000), // allow-wall-clock: the engine compares it with the live clock
        trace_id: "a".repeat(32),
        conversation_id,
      })
      .returning();
    await db
      .update(deviceCommands)
      .set({ conversation_id: null, task_run_id: String(run?.id) })
      .where(and(eq(deviceCommands.tenant_id, tenantId), eq(deviceCommands.id, command_id)));
    const device = await deviceStream();
    const { public_key } = await createTakeoverKeys();
    const joined = await join(conversation_id, session, public_key);
    expect(joined.status).toBe(200);
    expect(await joined.json()).toMatchObject({ command_id });
    await device.close();
  });

  test("signing out ends an open page", async () => {
    const { conversation_id } = await waitingHandover();
    const device = await deviceStream();
    const { tenantId, userId, db } = harness.server;
    const leaving = {
      ...(await browserSessionHeaders(harness.server, userId)),
      "x-subkit-client": "cockpit",
    };
    const [latest] = await db
      .select({ id: sessions.id })
      .from(sessions)
      .where(eq(sessions.tenant_id, tenantId))
      .orderBy(desc(sessions.created_at))
      .limit(1);
    const { public_key } = await createTakeoverKeys();
    const joined = await join(conversation_id, leaving, public_key);
    const { viewer_id } = (await joined.json()) as { viewer_id: string };
    const viewer = sse(
      await fetch(url(conversation_id, `/${viewer_id}/stream`), { headers: leaving }),
    );
    await db
      .update(sessions)
      .set({ revoked_at: new Date() }) // allow-wall-clock: the engine compares it with the live clock
      .where(and(eq(sessions.tenant_id, tenantId), eq(sessions.id, String(latest?.id))));
    expect(await viewer.next("ended")).toEqual({});
    await device.close();
  }, 20_000);

  test("with the device offline the person learns it at once", async () => {
    const { conversation_id } = await waitingHandover();
    const other = await enroll("Mac mini (Anna)");
    await harness.server.db
      .update(deviceCommands)
      .set({ device_id: other.device_id })
      .where(
        and(
          eq(deviceCommands.tenant_id, harness.server.tenantId),
          eq(deviceCommands.conversation_id, conversation_id),
        ),
      );
    const { public_key } = await createTakeoverKeys();
    const joined = await join(conversation_id, session, public_key);
    expect(joined.status).toBe(409);
    expect(await joined.json()).toEqual({ code: "device_offline" });
  });
});
