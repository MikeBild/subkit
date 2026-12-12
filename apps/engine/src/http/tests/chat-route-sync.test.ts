import { beforeAll, describe, expect, mock, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OpenAPIHono } from "@hono/zod-openapi";
import * as auditModule from "../../audit/index.ts";
import type { ChannelGateway } from "../../chat/gateway.ts";
import { ChatAdapterRegistry } from "../../chat/registry.ts";
import type { ChatSyncResult } from "../../chat/sync-turn.ts";
import type { ChatEvent } from "../../chat/types.ts";
import { getConfig, loadConfig } from "../../config/loader.ts";
import type { Db } from "../../db/client.ts";
import type { AppEnv } from "../openapi.ts";
import { registerChatRoutes } from "../routes/chat.ts";

async function ensureConfigLoaded(): Promise<void> {
  try {
    getConfig();
    return;
  } catch {}
  const dir = mkdtempSync(join(tmpdir(), "subkit-cfg-chat-sync-test-"));
  await loadConfig({
    env: { DATABASE_URL: "postgres://placeholder/http-test", NODE_ENV: "test" },
    configPathOverride: join(dir, "subkit.config.json"),
  });
}

const TENANT_ID = "00000000-0000-4000-8000-00000000c4a7";
const WORKSPACE_ID = "spaces/AAAA-test-space";

const INTERACTION_EVENT: ChatEvent = {
  platform: "google_chat",
  workspace_id: WORKSPACE_ID,
  channel_id: WORKSPACE_ID,
  user_id: "users/1234567890",
  kind: "interaction",
  interaction: { action_id: "approve", value: "AbCdEfGhIjKl" },
  event_key: "evt-ingest-contract-1",
  raw: {},
};

function gatewayFor(event: () => ChatEvent, verified = true): ChannelGateway {
  return {
    platform: "google_chat",
    send: async () => ({ platform_message_id: "msg-1" }),
    update: async () => {},
    ingest: async (_req, context) => {
      if (!verified) return new Response("Unauthorized", { status: 401 });
      const traffic = context.traffic_class;
      const next = event();
      await context.enqueue(
        traffic && traffic !== "organic" ? { ...next, traffic_class: traffic } : next,
      );
      return Response.json({ ok: true });
    },
  };
}

function makeHarness(opts: { verified?: boolean } = {}) {
  const enqueued: Array<{ event: ChatEvent }> = [];
  const registry = new ChatAdapterRegistry();
  registry.register(
    { tenant_id: TENANT_ID, platform: "google_chat", workspace_id: WORKSPACE_ID },
    gatewayFor(() => INTERACTION_EVENT, opts.verified ?? true),
  );
  const audits: unknown[] = [];
  const app = new OpenAPIHono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("db", {
      insert: () => ({ values: async (row: unknown) => audits.push(row) }),
    } as unknown as Db);
    await next();
  });
  registerChatRoutes(app, {
    registry,
    enqueue: async (job) => {
      enqueued.push(job);
    },
  });
  const post = (headers: Record<string, string> = {}) =>
    app.request("/v1/chat/google/events", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({ type: "CARD_CLICKED" }),
    });
  return { post, enqueued };
}

const audits: unknown[] = [];
mock.module("../../audit/index.ts", () => ({
  ...auditModule,
  auditAwait: async (entry: unknown) => {
    audits.push(entry);
    return entry;
  },
}));

describe("POST /v1/chat/google/events — gateway ingest contract", () => {
  test("a verified card click is enqueued exactly once and acknowledged", async () => {
    const h = makeHarness();
    const res = await h.post();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(h.enqueued).toHaveLength(1);
    expect(h.enqueued[0]?.event.interaction).toEqual({
      action_id: "approve",
      value: "AbCdEfGhIjKl",
    });
  });

  test("verified synthetic canary classification reaches the queued event", async () => {
    const h = makeHarness();
    const res = await h.post({ "x-subkit-traffic-class": "synthetic" });
    expect(res.status).toBe(200);
    expect(h.enqueued).toHaveLength(1);
    expect(h.enqueued[0]?.event.traffic_class).toBe("synthetic");
    expect(h.enqueued[0]?.event.raw).toEqual({});
  });

  test("a rejected signature answers 401 and enqueues nothing", async () => {
    const h = makeHarness({ verified: false });
    const res = await h.post();
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "bad_signature" });
    expect(h.enqueued).toHaveLength(0);
    expect(JSON.stringify(audits)).toContain("chat.message.denied");
  });
});

const MENTION_EVENT: ChatEvent = {
  platform: "google_chat",
  workspace_id: WORKSPACE_ID,
  channel_id: WORKSPACE_ID,
  thread_id: "spaces/AAAA-test-space/threads/T1",
  user_id: "users/1234567890",
  kind: "mention",
  text: "gib mir das wetter von übermorgen",
  event_key: "evt-f2-message-1",
  raw: {},
};

function makeSyncHarness(opts: { syncResult: ChatSyncResult; eventKind?: ChatEvent["kind"] }) {
  const enqueued: Array<{ event: ChatEvent }> = [];
  const syncTurnCalls: Array<{ event: ChatEvent; timeoutMs: number }> = [];

  const event: ChatEvent = { ...MENTION_EVENT, kind: opts.eventKind ?? "mention" };

  const adapter = gatewayFor(() => event);

  const registry = new ChatAdapterRegistry();
  registry.register(
    { tenant_id: TENANT_ID, platform: "google_chat", workspace_id: WORKSPACE_ID },
    adapter,
  );

  const app = new OpenAPIHono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("db", {} as Db);
    await next();
  });
  registerChatRoutes(app, {
    registry,
    enqueue: async (job) => {
      enqueued.push(job);
    },
    runSyncTurn: async (args) => {
      syncTurnCalls.push({ event: args.event, timeoutMs: args.timeoutMs });
      return opts.syncResult;
    },
  });

  const post = () =>
    app.request("/v1/chat/google/events", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "MESSAGE" }),
    });

  return { post, enqueued, syncTurnCalls };
}

describe("POST /v1/chat/google/events — F2 synchronous MESSAGE path", () => {
  beforeAll(async () => {
    await ensureConfigLoaded();
  });

  test("fast normal reply → body { text }, nothing enqueued", async () => {
    const h = makeSyncHarness({ syncResult: { deliver: "sync", text: "*20°C* and sunny" } });

    const res = await h.post();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/json");
    expect(await res.json()).toEqual({ text: "*20°C* and sunny" });
    expect(h.enqueued.length).toBe(0);
    expect(h.syncTurnCalls.length).toBe(1);
    expect(h.syncTurnCalls[0]?.event.kind).toBe("mention");
    expect(h.syncTurnCalls[0]?.timeoutMs).toBeGreaterThan(0);
  });

  test("awaiting_input / detached-timeout → body { ok:true }, nothing enqueued", async () => {
    const h = makeSyncHarness({ syncResult: { deliver: "acked" } });

    const res = await h.post();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(h.enqueued.length).toBe(0);
    expect(h.syncTurnCalls.length).toBe(1);
  });

  test("defer (no workspace) → falls through to enqueue once + { ok:true }", async () => {
    const h = makeSyncHarness({ syncResult: { deliver: "defer" } });

    const res = await h.post();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(h.enqueued.length).toBe(1);
    expect(h.enqueued[0]?.event.kind).toBe("mention");
    expect(h.syncTurnCalls.length).toBe(1);
  });

  test("no-double-send: sync arm delivers via body AND enqueues nothing", async () => {
    const h = makeSyncHarness({ syncResult: { deliver: "sync", text: "done" } });
    await h.post();
    expect(h.enqueued.length).toBe(0);
  });

  test("interaction MESSAGE is NOT hijacked by the sync path (only mention/slash_command)", async () => {
    const h = makeSyncHarness({
      syncResult: { deliver: "sync", text: "should not be used" },
      eventKind: "interaction",
    });

    const res = await h.post();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(h.syncTurnCalls.length).toBe(0);
    expect(h.enqueued.length).toBe(1);
  });
});
