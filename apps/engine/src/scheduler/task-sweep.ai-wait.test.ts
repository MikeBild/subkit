import { describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { auditLog, taskRuns } from "../db/schema/index.ts";
import { db, useTaskRunQueue, workspace } from "../queue/handlers/task-run-turn-fixtures.ts";
import type { TaskServiceDeps } from "../tasks/index.ts";
import { daily, grant, hold, runs, scheduled, settle, sweep } from "./task-sweep-fixtures.ts";

useTaskRunQueue("task_sweep_ai_wait");

const blocked: Record<"budget" | "ai_access", Partial<TaskServiceDeps>> = {
  budget: { llmBudgetAvailable: async () => false },
  ai_access: { aiAccessConfigured: async () => false },
};

const heldBy = { budget: "previous_run_active", ai_access: "ai_access_missing" } as const;

const shift = (date: Date | null | undefined, ms: number) =>
  new Date((date?.getTime() ?? 0) + ms).toISOString();

describe("a run that waits for AI budget or AI access never blocks its schedule for good", () => {
  for (const reason of ["budget", "ai_access"] as const)
    test(`a ${reason} wait ends at the deadline and the schedule starts once again`, async () => {
      const w = await workspace();
      const task = await scheduled(w, daily);
      await grant(w, task);
      expect(await sweep(w, "2027-03-27T07:00:00.000Z")).toHaveLength(1);
      const [run] = await runs(w, task);
      await db
        .update(taskRuns)
        .set({ state: "waiting", waiting_reason: reason })
        .where(and(eq(taskRuns.tenant_id, w.tenant_id), eq(taskRuns.id, run?.id ?? "")));

      expect(await sweep(w, shift(run?.deadline_at, -60_000), blocked[reason])).toEqual([]);
      expect((await runs(w, task))[0]).toMatchObject({ state: "waiting", waiting_reason: reason });

      expect(await sweep(w, "2027-03-28T06:00:00.000Z", blocked[reason])).toEqual([]);
      const [ended] = await runs(w, task);
      expect(ended).toMatchObject({
        state: "failed",
        waiting_reason: null,
        failure_code: "deadline_exceeded",
      });
      expect(ended?.ended_at).not.toBeNull();
      expect((await hold(w, task))?.reason).toBe(heldBy[reason]);
      const failed = await db
        .select({ actor_type: auditLog.actor_type, metadata: auditLog.metadata })
        .from(auditLog)
        .where(
          and(
            eq(auditLog.tenant_id, w.tenant_id),
            eq(auditLog.resource_id, run?.id ?? ""),
            eq(auditLog.action, "task_run.failed"),
          ),
        );
      expect(failed).toHaveLength(1);
      expect(failed[0]).toMatchObject({
        actor_type: "system",
        metadata: { previous_state: "waiting", failure_code: "deadline_exceeded" },
      });

      expect(await sweep(w, "2027-03-28T06:01:00.000Z")).toHaveLength(1);
      expect((await runs(w, task)).map((row) => [row.trigger, row.state])).toEqual([
        ["cron", "failed"],
        ["cron", "running"],
      ]);
      expect(await hold(w, task)).toEqual({ reason: null, since: null });
      await settle(w, task, "completed");
    }, 180_000);

  test("a budget wait still resumes before the deadline once the budget allows again", async () => {
    const w = await workspace();
    const task = await scheduled(w, daily);
    await grant(w, task);
    expect(await sweep(w, "2027-03-27T07:00:00.000Z")).toHaveLength(1);
    const [run] = await runs(w, task);
    await db
      .update(taskRuns)
      .set({ state: "waiting", waiting_reason: "budget" })
      .where(and(eq(taskRuns.tenant_id, w.tenant_id), eq(taskRuns.id, run?.id ?? "")));
    const before = shift(run?.deadline_at, -60_000);
    expect(await sweep(w, before, { llmBudgetAvailable: async () => true })).toEqual([
      run?.id ?? "",
    ]);
    expect((await runs(w, task))[0]).toMatchObject({ state: "running", waiting_reason: null });
    await settle(w, task, "completed");
  }, 180_000);
});
