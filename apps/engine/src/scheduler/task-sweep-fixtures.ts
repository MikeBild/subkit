import { and, asc, eq } from "drizzle-orm";
import { auditLog, taskGrants, taskRuns, tasks } from "../db/schema/index.ts";
import {
  db,
  ownedTask,
  taskInput,
  type Workspace,
} from "../queue/handlers/task-run-turn-fixtures.ts";
import type { Task, TaskServiceDeps } from "../tasks/index.ts";
import { sweepTenantTasks } from "./task-sweep.ts";

export const CREATED = new Date("2027-03-26T12:00:00.000Z");
export const at = (iso: string) => new Date(iso);

export function clock(now: Date): { deps: Partial<TaskServiceDeps>; enqueued: string[] } {
  const enqueued: string[] = [];
  return {
    enqueued,
    deps: {
      now: () => now,
      aiAccessConfigured: async () => true,
      enqueueRunTurn: async (_db, params) => {
        enqueued.push(params.task_run_id);
      },
    },
  };
}

export async function scheduled(w: Workspace, schedule: Partial<ReturnType<typeof taskInput>>) {
  const task = await ownedTask(w, taskInput(schedule), { now: () => CREATED });
  await db
    .update(tasks)
    .set({ updated_at: CREATED, created_at: CREATED })
    .where(and(eq(tasks.tenant_id, w.tenant_id), eq(tasks.id, task.id)));
  return task;
}

export const daily = { schedule_cron: "0 8 * * *", schedule_timezone: "Europe/Berlin" };

export async function grant(w: Workspace, task: Task): Promise<void> {
  await db.insert(taskGrants).values({
    tenant_id: w.tenant_id,
    task_id: task.id,
    fingerprint: task.fingerprint,
    environment: task.environment,
    valid_from: at("2026-01-01T00:00:00.000Z"),
    created_by: w.owner.id,
  });
}

export async function runs(w: Workspace, task: Task) {
  return await db
    .select()
    .from(taskRuns)
    .where(and(eq(taskRuns.tenant_id, w.tenant_id), eq(taskRuns.task_id, task.id)))
    .orderBy(asc(taskRuns.created_at));
}

export async function settle(
  w: Workspace,
  task: Task,
  state: "completed" | "result_ready" | "waiting",
) {
  await db
    .update(taskRuns)
    .set({ state, waiting_reason: state === "waiting" ? "question" : null })
    .where(
      and(
        eq(taskRuns.tenant_id, w.tenant_id),
        eq(taskRuns.task_id, task.id),
        eq(taskRuns.state, "running"),
      ),
    );
}

export async function taskAudit(w: Workspace, task: Task, action: string) {
  return await db
    .select({ result: auditLog.result, reason: auditLog.reason, metadata: auditLog.metadata })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.tenant_id, w.tenant_id),
        eq(auditLog.resource_id, task.id),
        eq(auditLog.action, action),
      ),
    )
    .orderBy(asc(auditLog.ts), asc(auditLog.id));
}

export async function sweep(
  w: Workspace,
  iso: string,
  overrides: Partial<TaskServiceDeps> = {},
): Promise<string[]> {
  const { deps, enqueued } = clock(at(iso));
  await sweepTenantTasks(db, w.tenant_id, at(iso), { ...deps, ...overrides });
  return enqueued;
}

export async function hold(w: Workspace, task: Task) {
  const [row] = await db
    .select({ reason: tasks.admission_hold_reason, since: tasks.admission_hold_since })
    .from(tasks)
    .where(and(eq(tasks.tenant_id, w.tenant_id), eq(tasks.id, task.id)));
  return row;
}
