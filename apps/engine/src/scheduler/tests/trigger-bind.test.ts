import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { auditLog, workflowsSchedules } from "../../db/schema/index.ts";
import { createWorkflowRow } from "../../execution/tests/setup.ts";
import { bindFromWorkflow, unbindFromWorkflow, updateSchedule } from "../repo.ts";
import { createSchedulerCtx, type SchedulerTestCtx } from "./setup.ts";

let ctx: SchedulerTestCtx;
let workflowId: string;

beforeEach(async () => {
  ctx = await createSchedulerCtx("trigger-bind");
  const wf = await createWorkflowRow(ctx.engine, {
    name: "sched-bind",
    slug: "sched-bind",
    steps: [{ id: "noop", kind: "transform", expression: "$input" }],
  });
  workflowId = wf.workflow_id;
});

afterEach(async () => {
  await ctx.cleanup();
});

const triggerDaily = {
  kind: "schedule" as const,
  cron: "0 9 * * *",
  tz: "Europe/Berlin",
  business_days_only: true,
  skip_dates: ["2026-12-25"],
};

describe("scheduler trigger bind/unbind helpers", () => {
  test("bindFromWorkflow inserts a single schedule row, idempotent on repeat", async () => {
    const first = await bindFromWorkflow(ctx.engine.testDb.db, {
      tenant_id: ctx.engine.tenantId,
      workflow_id: workflowId,
      trigger: triggerDaily,
      actor_id: null,
    });
    expect(first.status).toBe("created");
    expect(first.row.cron).toBe("0 9 * * *");
    expect(first.row.timezone).toBe("Europe/Berlin");
    expect(first.row.execution_mode).toBe("dev");

    const second = await bindFromWorkflow(ctx.engine.testDb.db, {
      tenant_id: ctx.engine.tenantId,
      workflow_id: workflowId,
      trigger: triggerDaily,
      actor_id: null,
    });
    expect(second.status).toBe("noop");

    const allRows = await ctx.engine.testDb.db
      .select()
      .from(workflowsSchedules)
      .where(
        and(
          eq(workflowsSchedules.tenant_id, ctx.engine.tenantId),
          eq(workflowsSchedules.workflow_id, workflowId),
        ),
      );
    expect(allRows.length).toBe(1);
    expect(allRows[0]?.input).toEqual({
      business_days_only: true,
      skip_dates: ["2026-12-25"],
    });
  });

  test("bindFromWorkflow rejects an invalid cron expression", async () => {
    await expect(
      bindFromWorkflow(ctx.engine.testDb.db, {
        tenant_id: ctx.engine.tenantId,
        workflow_id: workflowId,
        trigger: { kind: "schedule", cron: "not a cron", tz: "UTC" },
        actor_id: null,
      }),
    ).rejects.toThrow();
  });

  test("bindFromWorkflow rejects an unknown time zone instead of storing a schedule that never fires", async () => {
    await expect(
      bindFromWorkflow(ctx.engine.testDb.db, {
        tenant_id: ctx.engine.tenantId,
        workflow_id: workflowId,
        trigger: { kind: "schedule", cron: "0 9 * * *", tz: "Europe/Berln" },
        actor_id: null,
      }),
    ).rejects.toMatchObject({ code: "invalid_timezone" });
    const rows = await ctx.engine.testDb.db
      .select()
      .from(workflowsSchedules)
      .where(eq(workflowsSchedules.workflow_id, workflowId));
    expect(rows).toHaveLength(0);
  });

  test("bindFromWorkflow updates timezone in place when changed", async () => {
    await bindFromWorkflow(ctx.engine.testDb.db, {
      tenant_id: ctx.engine.tenantId,
      workflow_id: workflowId,
      trigger: triggerDaily,
      actor_id: null,
    });
    const updated = await bindFromWorkflow(ctx.engine.testDb.db, {
      tenant_id: ctx.engine.tenantId,
      workflow_id: workflowId,
      trigger: { ...triggerDaily, tz: "America/New_York" },
      actor_id: null,
    });
    expect(updated.status).toBe("updated");
    expect(updated.row.timezone).toBe("America/New_York");
  });

  test("bindFromWorkflow keeps saved workflow input across trigger rebinds", async () => {
    const triggerUtc = { ...triggerDaily, tz: "UTC" };
    const bindWith = (trigger: typeof triggerUtc) =>
      bindFromWorkflow(ctx.engine.testDb.db, {
        tenant_id: ctx.engine.tenantId,
        workflow_id: workflowId,
        trigger,
        actor_id: null,
      });
    const created = await bindWith(triggerUtc);
    await updateSchedule(ctx.engine.testDb.db, ctx.engine.tenantId, created.row.id, {
      input: { batch: 17, business_days_only: true, skip_dates: ["2026-12-25"] },
    });

    const retimed = await bindWith({ ...triggerUtc, tz: "Etc/UTC" });
    expect(retimed.status).toBe("updated");
    expect(retimed.row.id).toBe(created.row.id);
    expect(retimed.row.timezone).toBe("Etc/UTC");
    expect(retimed.row.input).toEqual({
      batch: 17,
      business_days_only: true,
      skip_dates: ["2026-12-25"],
    });

    const unchanged = await bindWith({ ...triggerUtc, tz: "Etc/UTC" });
    expect(unchanged.status).toBe("noop");
    expect((unchanged.row.input as { batch?: number }).batch).toBe(17);

    const reskipped = await bindWith({ ...triggerUtc, tz: "Etc/UTC", skip_dates: ["2026-12-31"] });
    expect(reskipped.status).toBe("updated");
    expect(reskipped.row.input).toEqual({
      batch: 17,
      business_days_only: true,
      skip_dates: ["2026-12-31"],
    });
  });

  test("bindFromWorkflow preserves an explicit dev execution mode", async () => {
    const bound = await bindFromWorkflow(ctx.engine.testDb.db, {
      tenant_id: ctx.engine.tenantId,
      workflow_id: workflowId,
      trigger: { ...triggerDaily, execution_mode: "dev" },
      actor_id: null,
    });
    expect(bound.row.execution_mode).toBe("dev");
  });

  test("bindFromWorkflow emits SCHEDULE_TRIGGER_BOUND audit row", async () => {
    await bindFromWorkflow(ctx.engine.testDb.db, {
      tenant_id: ctx.engine.tenantId,
      workflow_id: workflowId,
      trigger: triggerDaily,
      actor_id: null,
    });
    const audits = await ctx.engine.testDb.db
      .select({
        resource_type: auditLog.resource_type,
        actor_type: auditLog.actor_type,
        actor_id: auditLog.actor_id,
      })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.tenant_id, ctx.engine.tenantId),
          eq(auditLog.action, "schedule.trigger.bound"),
        ),
      );
    expect(audits.length).toBe(1);
    expect(audits[0]?.resource_type).toBe("workflow_schedule");
    expect(audits[0]).toMatchObject({ actor_type: "system", actor_id: null });
  });

  test("typed machine and ID-only legacy actors retain correct schedule audit provenance", async () => {
    const userId = "00000000-0000-4000-8000-000000000009";
    const machineId = "00000000-0000-4000-8000-000000000010";
    const legacyId = "00000000-0000-4000-8000-000000000011";
    const created = await bindFromWorkflow(ctx.engine.testDb.db, {
      tenant_id: ctx.engine.tenantId,
      workflow_id: workflowId,
      trigger: triggerDaily,
      actor_id: userId,
      actor_type: "user",
    });
    const [userAudit] = await ctx.engine.testDb.db
      .select({ actor_type: auditLog.actor_type, actor_id: auditLog.actor_id })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.resource_id, created.row.id),
          eq(auditLog.action, "schedule.trigger.bound"),
        ),
      );
    expect(userAudit).toEqual({ actor_type: "user", actor_id: userId });

    const bound = await bindFromWorkflow(ctx.engine.testDb.db, {
      tenant_id: ctx.engine.tenantId,
      workflow_id: workflowId,
      trigger: { ...triggerDaily, tz: "America/New_York" },
      actor_id: machineId,
      actor_type: "system_account",
    });
    expect(bound.status).toBe("updated");
    const machineAudits = await ctx.engine.testDb.db
      .select({ actor_type: auditLog.actor_type, actor_id: auditLog.actor_id })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.resource_id, created.row.id),
          eq(auditLog.action, "schedule.trigger.bound"),
        ),
      );
    expect(machineAudits).toContainEqual({ actor_type: "system_account", actor_id: machineId });

    await unbindFromWorkflow(ctx.engine.testDb.db, ctx.engine.tenantId, workflowId, legacyId);
    const [legacyAudit] = await ctx.engine.testDb.db
      .select({ actor_type: auditLog.actor_type, actor_id: auditLog.actor_id })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.resource_id, created.row.id),
          eq(auditLog.action, "schedule.trigger.unbound"),
        ),
      );
    expect(legacyAudit).toEqual({ actor_type: "unknown", actor_id: null });
  });

  test("unbindFromWorkflow removes the row + emits SCHEDULE_TRIGGER_UNBOUND", async () => {
    await bindFromWorkflow(ctx.engine.testDb.db, {
      tenant_id: ctx.engine.tenantId,
      workflow_id: workflowId,
      trigger: triggerDaily,
      actor_id: null,
    });
    const removed = await unbindFromWorkflow(
      ctx.engine.testDb.db,
      ctx.engine.tenantId,
      workflowId,
      null,
    );
    expect(removed).toBe(1);

    const remaining = await ctx.engine.testDb.db
      .select()
      .from(workflowsSchedules)
      .where(eq(workflowsSchedules.workflow_id, workflowId));
    expect(remaining.length).toBe(0);

    const audits = await ctx.engine.testDb.db
      .select({ actor_type: auditLog.actor_type, actor_id: auditLog.actor_id })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.tenant_id, ctx.engine.tenantId),
          eq(auditLog.action, "schedule.trigger.unbound"),
        ),
      );
    expect(audits.length).toBe(1);
    expect(audits[0]).toEqual({ actor_type: "system", actor_id: null });
  });

  test("unbindFromWorkflow with no prior schedule returns 0", async () => {
    const removed = await unbindFromWorkflow(
      ctx.engine.testDb.db,
      ctx.engine.tenantId,
      workflowId,
      null,
    );
    expect(removed).toBe(0);
  });
});
