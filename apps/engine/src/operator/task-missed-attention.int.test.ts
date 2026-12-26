import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { scheduleOccurrences, taskGrants, taskRuns, tasks, tenants } from "../db/schema/index.ts";
import { createTestDb, type TestDb } from "../db/tests/setup.ts";
import { readTaskAttention, type TaskAttentionScope, taskAttentionHref } from "./task-attention.ts";

let ctx: TestDb;
let tenant_id = "";
let other_tenant_id = "";

const OWNER = "bbbbbbbb-0000-4000-8000-000000000001";
const COLLEAGUE = "bbbbbbbb-0000-4000-8000-000000000002";
const ADMIN = "bbbbbbbb-0000-4000-8000-000000000003";
const NOW = new Date("2026-11-21T20:00:00.000Z");
const HOUR = 3_600_000;
const FINGERPRINT = "c".repeat(64);

type RunState = (typeof taskRuns.$inferInsert)["state"];
type Trigger = (typeof taskRuns.$inferInsert)["trigger"];

const ownerScope = (): TaskAttentionScope => ({ tenant_id, owner_id: OWNER, viewer_id: OWNER });
const colleagueScope = (): TaskAttentionScope => ({
  tenant_id,
  owner_id: COLLEAGUE,
  viewer_id: COLLEAGUE,
});
const adminScope = (): TaskAttentionScope => ({ tenant_id, owner_id: null, viewer_id: ADMIN });

async function seedScheduledTask(
  values: Partial<typeof tasks.$inferInsert> = {},
  tenant = tenant_id,
): Promise<string> {
  const [row] = await ctx.db
    .insert(tasks)
    .values({
      locale: "en",
      tenant_id: tenant,
      name: "Morning digest",
      owner_id: OWNER,
      goal: "Summarise the overnight mail",
      done_when: "The digest is in the inbox",
      plan: { title: "Digest", goal: "Summarise", steps: [] },
      bindings: { workflow_ids: [], connector_ids: [], skill_slugs: [], web_search: false },
      environment: "prod",
      fingerprint: FINGERPRINT,
      schedule_cron: "0 * * * *",
      schedule_timezone: "UTC",
      last_claimed_at: new Date(NOW.getTime() - 30 * 60_000),
      ...values,
    })
    .returning({ id: tasks.id });
  if (!row) throw new Error("task fixture missing");
  await ctx.db.insert(taskGrants).values({
    tenant_id: tenant,
    task_id: row.id,
    fingerprint: FINGERPRINT,
    environment: "prod",
    valid_from: new Date(NOW.getTime() - 48 * HOUR),
    valid_until: new Date(NOW.getTime() + 60 * 24 * HOUR),
    created_by: OWNER,
  });
  return row.id;
}

async function seedRun(
  task_id: string,
  state: RunState,
  created_at: Date,
  trigger: Trigger = "cron",
  tenant = tenant_id,
): Promise<void> {
  await ctx.db.insert(taskRuns).values({
    tenant_id: tenant,
    task_id,
    task_revision: 1,
    fingerprint: FINGERPRINT,
    trigger,
    state,
    deadline_at: new Date(created_at.getTime() + 4 * HOUR),
    trace_id: "d".repeat(32),
    created_at,
    ...(state === "completed" ? { completed_at: created_at } : {}),
    ...(state === "failed" ? { failure_code: "turn_failed", ended_at: created_at } : {}),
  });
}

async function missed(
  task_id: string,
  due: string,
  state: "skipped" | "held",
  reason_code: string,
  skipped_count: number,
  tenant = tenant_id,
): Promise<void> {
  await ctx.db.insert(scheduleOccurrences).values({
    tenant_id: tenant,
    task_id,
    due_at: new Date(due),
    last_due_at: new Date(due),
    state,
    reason_code,
    skipped_count,
  });
}

async function itemFor(scope: TaskAttentionScope, task_id: string) {
  const found = await readTaskAttention(ctx.db, scope, NOW);
  const items = found.filter((candidate) => candidate.item.subject?.id === task_id);
  expect(items.length).toBeLessThanOrEqual(1);
  return items[0]?.item ?? null;
}

beforeAll(async () => {
  ctx = await createTestDb("operator_task_missed_attention");
  const [mine, other] = await ctx.db
    .insert(tenants)
    .values([
      { slug: "t-task-missed", display_name: "Task missed" },
      { slug: "t-task-missed-other", display_name: "Task missed other" },
    ])
    .returning();
  if (!mine || !other) throw new Error("tenant fixture missing");
  tenant_id = mine.id;
  other_tenant_id = other.id;
});

afterAll(async () => {
  await ctx.cleanup();
});

describe("AC-2: missed planned runs of an agent task need attention once", () => {
  test("many missed occurrences since the last success are one item with count, reasons and link", async () => {
    const task = await seedScheduledTask();
    await seedRun(task, "completed", new Date("2026-11-21T03:00:00.000Z"));
    await missed(task, "2026-11-21T02:00:00.000Z", "skipped", "previous_run_active", 4);
    await missed(task, "2026-11-21T08:00:00.000Z", "skipped", "calendar_weekend", 5);
    expect(await itemFor(ownerScope(), task)).toBeNull();

    await missed(task, "2026-11-21T09:00:00.000Z", "skipped", "previous_run_active", 6);
    await missed(task, "2026-11-21T12:00:00.000Z", "held", "ai_access_missing", 1);
    await missed(task, "2026-11-21T13:00:00.000Z", "held", "ai_access_missing", 2);
    expect(await itemFor(ownerScope(), task)).toEqual({
      id: `task:${task}`,
      class: "failing",
      severity: "notice",
      kind: "task",
      subject: { kind: "task", id: task, name: "Morning digest", environment: "prod" },
      reason: "schedule_runs_missed",
      trigger: { kind: "schedule", name: null },
      cause_class: null,
      counts: { missed_runs: 9 },
      since: "2026-11-21T09:00:00.000Z",
      deadline: null,
      detail: "ai_access_missing, previous_run_active",
      actions: [
        { verb: "open", href: taskAttentionHref(task), primary: true, permission: "task:read" },
      ],
    });
  });

  test("the next successful scheduled run clears the item, a manual run does not", async () => {
    const task = await seedScheduledTask();
    await missed(task, "2026-11-21T09:00:00.000Z", "held", "ai_access_missing", 1);
    await seedRun(task, "completed", new Date("2026-11-21T10:00:00.000Z"), "manual");
    expect((await itemFor(ownerScope(), task))?.reason).toBe("schedule_runs_missed");
    await seedRun(task, "completed", new Date("2026-11-21T11:00:00.000Z"));
    expect(await itemFor(ownerScope(), task)).toBeNull();
  });

  test("a failure streak keeps its own item and gets no second one", async () => {
    const task = await seedScheduledTask();
    await missed(task, "2026-11-21T09:00:00.000Z", "skipped", "previous_run_active", 3);
    await seedRun(task, "failed", new Date("2026-11-21T10:00:00.000Z"));
    expect((await itemFor(ownerScope(), task))?.reason).toBe("task_run_failed");
  });

  test("an automatically or manually paused task reports no missed runs", async () => {
    const paused = await seedScheduledTask({
      paused_at: new Date("2026-11-21T10:00:00.000Z"),
      paused_reason: "owner_unavailable",
    });
    await missed(paused, "2026-11-21T09:00:00.000Z", "held", "ai_access_missing", 2);
    expect(await itemFor(ownerScope(), paused)).toBeNull();
    expect((await itemFor(adminScope(), paused))?.reason).toBe("task_owner_unavailable");

    const chosen = await seedScheduledTask({
      paused_at: new Date("2026-11-21T10:00:00.000Z"),
      paused_reason: "owner_request",
    });
    await missed(chosen, "2026-11-21T09:00:00.000Z", "held", "ai_access_missing", 2);
    expect(await itemFor(adminScope(), chosen)).toBeNull();
  });
});

describe("a task without a schedule", () => {
  test("reports no missed runs once its schedule is removed", async () => {
    const task = await seedScheduledTask();
    await missed(task, "2026-11-21T09:00:00.000Z", "held", "ai_access_missing", 2);
    expect((await itemFor(ownerScope(), task))?.reason).toBe("schedule_runs_missed");
    await ctx.db.update(tasks).set({ schedule_cron: null }).where(eq(tasks.id, task));
    expect(await itemFor(ownerScope(), task)).toBeNull();
  });
});

describe("AC-3: missed task runs follow the task's read access", () => {
  test("the owner and admins see the item, a colleague and another tenant do not", async () => {
    const task = await seedScheduledTask();
    await missed(task, "2026-11-21T09:00:00.000Z", "held", "ai_access_missing", 2);
    expect((await itemFor(ownerScope(), task))?.counts).toEqual({ missed_runs: 2 });
    expect((await itemFor(adminScope(), task))?.counts).toEqual({ missed_runs: 2 });
    expect(await itemFor(colleagueScope(), task)).toBeNull();

    const foreign = await seedScheduledTask({}, other_tenant_id);
    await missed(
      foreign,
      "2026-11-21T09:00:00.000Z",
      "held",
      "ai_access_missing",
      2,
      other_tenant_id,
    );
    expect(await itemFor(adminScope(), foreign)).toBeNull();
  });
});
