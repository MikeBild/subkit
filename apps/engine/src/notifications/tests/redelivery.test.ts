import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import type { PgBoss } from "pg-boss";
import { NOTIFICATION_COPY } from "../../chat/public/decision-copy.ts";
import { events, taskRuns, tasks, tenants, users, workflows } from "../../db/schema/index.ts";
import {
  notificationChannels,
  notificationDeliveries,
  notificationRules,
} from "../../db/schema/notifications.ts";
import { builtinRoleId } from "../../rbac/roles.ts";
import { createDeterministicUuidFactory } from "../../test-helpers/determinism/ids.ts";
import {
  fanoutEventRow,
  type NotificationRedeliveryJob,
  redeliverNotification,
} from "../../webhooks/outbound/fanout.ts";
import { __resetBreakers } from "../circuit-breaker.ts";
import { __resetRateLimiter } from "../rate-limit.ts";
import { nextRedelivery, refusedByRateLimit } from "../redelivery.ts";
import type { NotificationAdapter } from "../service.ts";
import { createNotificationCtx, FakeAdapter, type NotificationTestCtx } from "./setup.ts";

const nextId = createDeterministicUuidFactory(0x7a5c21);

let ctx: NotificationTestCtx;
let workflow_id: string;
let task_id: string;
let adapter: FakeAdapter;
let queued: { job: NotificationRedeliveryJob; startAfter: number; retryLimit: number }[];

const boss = {
  send: async (
    _queue: string,
    job: NotificationRedeliveryJob,
    options: { startAfter: number; retryLimit: number },
  ) => {
    queued.push({ job, ...options });
    return "job";
  },
} as unknown as PgBoss;
const opts = {
  notificationAdapterResolver: () => adapter as unknown as NotificationAdapter,
};

beforeAll(async () => {
  ctx = await createNotificationCtx("redelivery");
  const [workflow] = await ctx.db
    .insert(workflows)
    .values({
      tenant_id: ctx.tenant_id,
      slug: "mail",
      name: "Mail <!channel> outbox",
      lifecycle: "active",
    })
    .returning({ id: workflows.id });
  workflow_id = workflow!.id;
  const [owner] = await ctx.db
    .insert(users)
    .values({
      tenant_id: ctx.tenant_id,
      email: "owner@redelivery.test",
      role_id: await builtinRoleId(ctx.db, "admin"),
    })
    .returning({ id: users.id });
  const [task] = await ctx.db
    .insert(tasks)
    .values({
      tenant_id: ctx.tenant_id,
      name: "Wochenbericht",
      owner_id: owner!.id,
      goal: "private goal",
      done_when: "sent",
      plan: {},
      bindings: { workflow_ids: [], connector_ids: [], skill_slugs: [], web_search: false },
      environment: "prod",
      fingerprint: "f".repeat(64),
      locale: "de",
    })
    .returning({ id: tasks.id });
  task_id = task!.id;
});

afterAll(async () => {
  await ctx.cleanup();
});

beforeEach(async () => {
  __resetBreakers();
  __resetRateLimiter();
  adapter = new FakeAdapter();
  queued = [];
  await ctx.db.delete(notificationDeliveries);
  await ctx.db.delete(notificationRules);
  await ctx.db.delete(notificationChannels);
  await ctx.db.update(tenants).set({ language: "en" }).where(eq(tenants.id, ctx.tenant_id));
});

async function channelRule(
  name: string,
  channel: Partial<typeof notificationChannels.$inferInsert> = {},
): Promise<void> {
  await ctx.db.insert(notificationChannels).values({
    tenant_id: ctx.tenant_id,
    workspace_id: "W_TEAM",
    channel_id: name,
    platform: "teams",
    ...channel,
  });
  await ctx.db.insert(notificationRules).values({
    tenant_id: ctx.tenant_id,
    name,
    event_pattern: "*",
    severity: "info",
    target_workspace_id: "W_TEAM",
    target_channel_id: name,
  });
}

async function emit(type: string, payload: Record<string, unknown>): Promise<number> {
  const [row] = await ctx.db
    .insert(events)
    .values({ tenant_id: ctx.tenant_id, channel: "execution.status", type, payload })
    .returning({ id: events.id });
  await fanoutEventRow(ctx.db, boss, row!.id, opts);
  return row!.id;
}

const failed = () => ({ workflow_id, failure: { error_code: "timeout", error_message: "secret" } });

function rateLimited(retryAfter: number): Error {
  return Object.assign(new Error("slow down"), { code: "RATE_LIMITED", retryAfter });
}

describe("a held notification", () => {
  test("arrives once later on its own channel, not again on the others", async () => {
    await channelRule("C_BUSY", { rate_limit_per_minute: 1 });
    await channelRule("C_FREE");
    await emit("execution.failed", failed());
    await emit("execution.failed", failed());
    expect(adapter.sends.map((sent) => sent.channel_id)).toEqual(["C_BUSY", "C_FREE", "C_FREE"]);
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({ retryLimit: 0, job: { attempt: 1 } });
    expect(queued[0]!.startAfter).toBeGreaterThanOrEqual(59);

    __resetRateLimiter();
    expect(await redeliverNotification(ctx.db, boss, queued[0]!.job, opts)).toBe(1);
    expect(adapter.sends).toHaveLength(4);
    expect(adapter.sends[3]?.channel_id).toBe("C_BUSY");
    expect(queued).toHaveLength(1);
  });

  test("waits for an open breaker to close", async () => {
    await channelRule("C_DOWN", {
      circuit_state: "open",
      circuit_open_until: new Date(Date.now() + 240_000), // allow-wall-clock: the breaker compares with the real clock
    });
    await emit("execution.failed", failed());
    expect(adapter.sends).toHaveLength(0);
    expect(queued[0]!.startAfter).toBeGreaterThanOrEqual(239);
  });

  test("is sent again only when the channel clearly refused it", async () => {
    await channelRule("C_TEAM");
    adapter.failOn = () => {
      throw rateLimited(30);
    };
    await emit("execution.failed", failed());
    expect(queued).toHaveLength(1);
    expect(queued[0]!.startAfter).toBeGreaterThanOrEqual(30);
    adapter.failOn = () => {
      throw new Error("socket closed after the request was written");
    };
    await emit("execution.failed", failed());
    expect(queued).toHaveLength(1);
  });

  test("is dropped when the task no longer waits, and when its rule is gone", async () => {
    await channelRule("C_TASK", { rate_limit_per_minute: 0 });
    const [run] = await ctx.db
      .insert(taskRuns)
      .values({
        tenant_id: ctx.tenant_id,
        task_id,
        task_revision: 1,
        fingerprint: "f".repeat(64),
        trigger: "manual",
        state: "waiting",
        waiting_reason: "question",
        deadline_at: new Date("2030-01-01T00:00:00.000Z"),
        trace_id: "a".repeat(32),
      })
      .returning({ id: taskRuns.id });
    await emit("task_run.waiting", { task_run_id: run!.id, task_id, waiting_reason: "question" });
    const { job } = queued[0]!;
    await ctx.db.update(notificationChannels).set({ rate_limit_per_minute: 60 });
    await ctx.db.update(taskRuns).set({ state: "running", waiting_reason: null });
    expect(await redeliverNotification(ctx.db, boss, job, opts)).toBe(0);
    await ctx.db.update(taskRuns).set({ state: "waiting", waiting_reason: "question" });
    expect(await redeliverNotification(ctx.db, boss, job, opts)).toBe(1);
    await emit("task_run.waiting", { task_run_id: run!.id, task_id, waiting_reason: "question" });
    expect(adapter.sends).toHaveLength(2);
    expect(await redeliverNotification(ctx.db, boss, job, opts)).toBe(0);
    await ctx.db.delete(notificationRules);
    expect(await redeliverNotification(ctx.db, boss, job, opts)).toBe(0);
    expect(adapter.sends).toHaveLength(2);
  });

  test("is dropped when the connector works again or the permission was renewed", async () => {
    await channelRule("C_LATE", { rate_limit_per_minute: 0 });
    const connector = { connector_id: nextId(), connector_slug: "mail" };
    await emit("connector.auth_failed", { ...connector, reason: "credential_rejected" });
    await emit("task.grant_expiring", { grant_id: nextId(), task_id });
    await ctx.db.update(notificationChannels).set({ rate_limit_per_minute: 60 });
    await ctx.db.insert(events).values({
      tenant_id: ctx.tenant_id,
      channel: "execution.status",
      type: "connector.oauth.callback_succeeded",
      payload: connector,
    });
    expect(queued).toHaveLength(2);
    for (const { job } of queued)
      expect(await redeliverNotification(ctx.db, boss, job, opts)).toBe(0);
  });

  test("is given up after five later tries", () => {
    const delays = [0, 1, 2, 3, 4].map((attempt) => nextRedelivery("r", attempt, 0, 1)?.delay_ms);
    expect(delays).toEqual([60_000, 300_000, 900_000, 3_600_000, 10_800_000]);
    expect(nextRedelivery("r", 5, 0, 1)).toBeNull();
    expect(refusedByRateLimit(new Error("429"))).toBeNull();
  });
});

describe("the notification text", () => {
  test("names the subject and the reason, never the error text or a mention", async () => {
    await channelRule("C_TEXT");
    await emit("execution.failed", failed());
    const text = adapter.sends[0]?.text ?? "";
    expect(text).toContain("A run of “Mail !channel outbox” failed\nReason: timeout");
    expect(text).not.toContain("secret");
    expect(text).not.toContain("<!");
  });

  test("speaks the language of the workspace and keeps the goal private", async () => {
    await channelRule("C_TEXT");
    await ctx.db.update(tenants).set({ language: "de" }).where(eq(tenants.id, ctx.tenant_id));
    await emit("task_run.failed", { task_id, failure_code: "deadline_exceeded" });
    const text = adapter.sends[0]?.text ?? "";
    const copy = NOTIFICATION_COPY.de;
    expect(text).toContain(
      `${copy.taskFailed("Wochenbericht")}\n${copy.taskFailure.deadline_exceeded}`,
    );
    expect(text).not.toContain("private goal");
  });

  test("an event of your own keeps its name", async () => {
    await channelRule("C_TEXT");
    await emit("invoice.paid", { amount: 12 });
    expect(adapter.sends[0]?.text).toBe("[INFO] invoice.paid");
  });
});
