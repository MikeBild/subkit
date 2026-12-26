import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import type { PgBoss } from "pg-boss";
import { SLACK_DECISION_COPY } from "../../chat/public/decision-copy.ts";
import { SubkitCliAdapter } from "../../chat/subkit-cli/adapter.ts";
import type { ChatDelivery } from "../../chat/types.ts";
import {
  executions,
  scheduleOccurrences,
  taskRuns,
  tasks,
  tenants,
  users,
  workflowsSchedules,
} from "../../db/schema/index.ts";
import {
  cliNotificationInbox,
  notificationChannels,
  notificationDeliveries,
  notificationRules,
} from "../../db/schema/notifications.ts";
import { builtinRoleId } from "../../rbac/roles.ts";
import { seedTenant, seedWorkflow } from "../../test-helpers/seed.ts";
import { fanoutEvent } from "../../webhooks/outbound/fanout.ts";
import { __resetBreakers } from "../circuit-breaker.ts";
import type { NotificationEvent } from "../matcher.ts";
import { __resetRateLimiter } from "../rate-limit.ts";
import { dispatchEvent, type NotificationAdapter } from "../service.ts";
import { createNotificationCtx, FakeAdapter, type NotificationTestCtx } from "./setup.ts";

const PLANNED = new Date("2026-11-21T03:00:00.000Z");
const STARTED = new Date("2026-11-21T06:00:00.000Z");
const EN_SENTENCE = SLACK_DECISION_COPY.en.ranLate("3 hours", false, 2);
const DE_SENTENCE = SLACK_DECISION_COPY.de.ranLate("3 Stunden", false, 2);

const fakeBoss = { send: async () => "stub-job-id" } as unknown as PgBoss;

let ctx: NotificationTestCtx;
let otherTenant: string;
let workflow_id: string;
let schedule_id: string;
let lateExecution: string;
let onTimeExecution: string;
let manualExecution: string;
let lateTaskRun: string;
let task_id: string;

async function setLanguage(language: "de" | "en") {
  await ctx.db.update(tenants).set({ language }).where(eq(tenants.id, ctx.tenant_id));
}

beforeAll(async () => {
  ctx = await createNotificationCtx("late_run");
  otherTenant = (await seedTenant(ctx.db, { slug: "late-run-b", display_name: "Late B" })).id;
  const { workflow } = await seedWorkflow(ctx.db, {
    tenant_id: ctx.tenant_id,
    slug: "late-report",
    name: "Late report",
  });
  workflow_id = workflow.id;
  const [schedule] = await ctx.db
    .insert(workflowsSchedules)
    .values({ tenant_id: ctx.tenant_id, workflow_id, cron: "0 * * * *" })
    .returning({ id: workflowsSchedules.id });
  schedule_id = schedule?.id ?? "";
  const run = (request_source: string) => ({
    tenant_id: ctx.tenant_id,
    workflow_id,
    status: "succeeded" as const,
    request_source,
    execution_mode: "prod" as const,
    started_at: STARTED,
    finished_at: STARTED,
    created_at: STARTED,
  });
  const rows = await ctx.db
    .insert(executions)
    .values([run("scheduler"), run("scheduler"), run("api")])
    .returning({ id: executions.id });
  lateExecution = rows[0]?.id ?? "";
  onTimeExecution = rows[1]?.id ?? "";
  manualExecution = rows[2]?.id ?? "";
  await ctx.db.insert(scheduleOccurrences).values([
    {
      tenant_id: ctx.tenant_id,
      workflow_id,
      schedule_id,
      due_at: PLANNED,
      last_due_at: new Date("2026-11-21T05:00:00.000Z"),
      started_at: STARTED,
      state: "ran_late",
      reason_code: "merged_missed",
      skipped_count: 2,
      execution_id: lateExecution,
    },
    {
      tenant_id: ctx.tenant_id,
      workflow_id,
      schedule_id,
      due_at: STARTED,
      last_due_at: STARTED,
      started_at: STARTED,
      state: "ran",
      reason_code: null,
      skipped_count: 0,
      execution_id: onTimeExecution,
    },
  ]);

  const [owner] = await ctx.db
    .insert(users)
    .values({
      tenant_id: ctx.tenant_id,
      email: "owner@late.test",
      role_id: await builtinRoleId(ctx.db, "admin"),
    })
    .returning();
  const [task] = await ctx.db
    .insert(tasks)
    .values({
      tenant_id: ctx.tenant_id,
      name: "Weekly report",
      owner_id: owner?.id ?? "",
      goal: "send the weekly report",
      done_when: "the report is sent",
      plan: {},
      bindings: { workflow_ids: [], connector_ids: [], skill_slugs: [], web_search: false },
      environment: "prod",
      fingerprint: "f".repeat(64),
      locale: "en",
    })
    .returning();
  task_id = task?.id ?? "";
  const [taskRun] = await ctx.db
    .insert(taskRuns)
    .values({
      tenant_id: ctx.tenant_id,
      task_id,
      task_revision: 1,
      fingerprint: "f".repeat(64),
      trigger: "cron",
      state: "result_ready",
      deadline_at: new Date("2026-11-24T10:00:00.000Z"),
      trace_id: "c".repeat(32),
    })
    .returning();
  lateTaskRun = taskRun?.id ?? "";
  await ctx.db.insert(scheduleOccurrences).values({
    tenant_id: ctx.tenant_id,
    task_id,
    task_run_id: lateTaskRun,
    due_at: PLANNED,
    last_due_at: new Date("2026-11-21T05:00:00.000Z"),
    started_at: STARTED,
    state: "ran_late",
    reason_code: "merged_missed",
    skipped_count: 2,
  });
}, 120_000);

afterAll(async () => {
  await ctx?.cleanup();
}, 120_000);

beforeEach(async () => {
  __resetBreakers();
  __resetRateLimiter();
  await ctx.db.delete(cliNotificationInbox);
  await ctx.db.delete(notificationDeliveries);
  await ctx.db.delete(notificationRules);
  await ctx.db.delete(notificationChannels);
  await setLanguage("en");
});

async function chatRule(platform: "slack" | "teams", tenant_id = ctx.tenant_id) {
  await ctx.db.insert(notificationChannels).values({
    tenant_id,
    workspace_id: `W_${platform}`,
    channel_id: "C_OWNER",
    platform,
  });
  await ctx.db.insert(notificationRules).values({
    tenant_id,
    name: `owner ${platform}`,
    event_pattern: "*",
    severity: "info",
    target_workspace_id: `W_${platform}`,
    target_channel_id: "C_OWNER",
  });
}

function succeeded(execution_id: string, tenant_id = ctx.tenant_id): NotificationEvent {
  return {
    tenant_id,
    type: "execution.succeeded",
    severity: "info",
    request_source: "scheduler",
    workflow_id,
    payload: { execution_id, workflow_id, duration_ms: 12 },
  };
}

function occurrencesOf(text: string | undefined, sentence: string): number {
  return (text ?? "").split(sentence).length - 1;
}

async function deliverTo(platform: "slack" | "teams", event: NotificationEvent) {
  // The channel row decides the platform; the fake adapter only records what is sent.
  const adapter = new FakeAdapter();
  const result = await dispatchEvent(
    { db: ctx.db, resolveAdapter: () => adapter as unknown as NotificationAdapter },
    event,
  );
  expect(result.delivered).toBe(1);
  return adapter.sends[0] as ChatDelivery;
}

describe("AC-1: a late scheduled run says so in the chat", () => {
  test("a merged late workflow run carries the sentence once, an on-time run none", async () => {
    await chatRule("teams");
    const late = await deliverTo("teams", succeeded(lateExecution));
    expect(occurrencesOf(late.text, EN_SENTENCE)).toBe(1);
    expect(late.text).toContain("execution.succeeded");
    expect(late.notification?.event_payload).toMatchObject({ late_run: EN_SENTENCE });

    const onTime = await deliverTo("teams", succeeded(onTimeExecution));
    expect(onTime.text).not.toContain("later than planned");
    expect(onTime.notification?.event_payload).not.toHaveProperty("late_run");

    const manual = await deliverTo("teams", succeeded(manualExecution));
    expect(manual.text).not.toContain("later than planned");
  }, 60_000);

  test("the sentence is in the workspace language", async () => {
    await setLanguage("de");
    await chatRule("slack");
    const late = await deliverTo("slack", succeeded(lateExecution));
    expect(occurrencesOf(late.text, DE_SENTENCE)).toBe(1);
    expect(late.text).not.toContain("later than planned");
  }, 60_000);

  test("a late task result: the Slack card carries it once, other platforms in the text", async () => {
    const event: NotificationEvent = {
      tenant_id: ctx.tenant_id,
      type: "task_run.result_ready",
      severity: "info",
      payload: { task_run_id: lateTaskRun, task_id, trigger: "cron" },
    };
    await chatRule("slack");
    const slack = await deliverTo("slack", event);
    expect(occurrencesOf(JSON.stringify(slack.card), EN_SENTENCE)).toBe(1);
    expect(slack.text).not.toContain(EN_SENTENCE);

    await ctx.db.delete(notificationRules);
    await chatRule("teams");
    const teams = await deliverTo("teams", event);
    expect(teams.card).toBeUndefined();
    expect(occurrencesOf(teams.text, EN_SENTENCE)).toBe(1);
  }, 60_000);

  test("the local inbox keeps a late success with the sentence and drops an on-time one", async () => {
    await ctx.db.insert(notificationRules).values({
      tenant_id: ctx.tenant_id,
      name: "inbox",
      event_pattern: "*",
      severity: "info",
      target_workspace_id: "_cli",
      target_channel_id: "_inbox",
    });
    const adapter = new SubkitCliAdapter(ctx.db);
    for (const execution_id of [lateExecution, onTimeExecution]) {
      await fanoutEvent({
        db: ctx.db,
        boss: fakeBoss,
        tenant_id: ctx.tenant_id,
        event_type: "execution.succeeded",
        event_row_id: 1,
        payload: { execution_id, workflow_id, duration_ms: 12, request_source: "scheduler" },
        notificationAdapterResolver: () => adapter as unknown as NotificationAdapter,
      });
    }
    const inbox = await ctx.db
      .select()
      .from(cliNotificationInbox)
      .where(eq(cliNotificationInbox.tenant_id, ctx.tenant_id));
    expect(inbox).toHaveLength(1);
    expect(inbox[0]?.event_payload).toMatchObject({
      execution_id: lateExecution,
      late_run: EN_SENTENCE,
    });
    expect(inbox[0]?.resource_id).toBe(lateExecution);
  }, 60_000);

  test("the sentence survives the deletion of the schedule", async () => {
    await ctx.db.delete(workflowsSchedules).where(eq(workflowsSchedules.id, schedule_id));
    await chatRule("teams");
    const late = await deliverTo("teams", succeeded(lateExecution));
    expect(occurrencesOf(late.text, EN_SENTENCE)).toBe(1);
  }, 60_000);

  test("AC-3: another tenant naming the same execution gets no sentence", async () => {
    await chatRule("teams", otherTenant);
    const adapter = new FakeAdapter();
    const result = await dispatchEvent(
      { db: ctx.db, resolveAdapter: () => adapter as unknown as NotificationAdapter },
      succeeded(lateExecution, otherTenant),
    );
    expect(result.delivered).toBe(1);
    expect(adapter.sends[0]?.text).not.toContain("later than planned");
  }, 60_000);
});
