import { and, desc, eq, isNotNull, ne, sql } from "drizzle-orm";
import { type Executor, taskRuns } from "../../db/index.ts";

export interface SetupConfirmationSubject {
  tenant_id: string;
  task_id: string;
  id: string;
  fingerprint: string;
  result_rejected_at: Date | null;
}

export async function confirmedSetupRun(
  tx: Executor,
  run: SetupConfirmationSubject,
): Promise<string | null> {
  if (run.result_rejected_at !== null) return null;
  const [basis] = await tx
    .select({ id: taskRuns.id })
    .from(taskRuns)
    .where(
      and(
        eq(taskRuns.tenant_id, run.tenant_id),
        eq(taskRuns.task_id, run.task_id),
        eq(taskRuns.fingerprint, run.fingerprint),
        eq(taskRuns.state, "completed"),
        isNotNull(taskRuns.completed_by),
        ne(taskRuns.id, run.id),
        sql`NOT EXISTS (
          SELECT 1 FROM task_runs rejected
           WHERE rejected.tenant_id = ${taskRuns.tenant_id}
             AND rejected.task_id = ${taskRuns.task_id}
             AND rejected.fingerprint = ${taskRuns.fingerprint}
             AND rejected.result_rejected_at > ${taskRuns.completed_at})`,
      ),
    )
    .orderBy(desc(taskRuns.completed_at))
    .limit(1);
  return basis?.id ?? null;
}

export function hasConfirmedSetup() {
  return sql`${taskRuns.result_rejected_at} IS NULL AND EXISTS (
    SELECT 1 FROM task_runs basis
     WHERE basis.tenant_id = ${taskRuns.tenant_id}
       AND basis.task_id = ${taskRuns.task_id}
       AND basis.fingerprint = ${taskRuns.fingerprint}
       AND basis.state = 'completed'
       AND basis.completed_by IS NOT NULL
       AND basis.id <> ${taskRuns.id}
       AND NOT EXISTS (
         SELECT 1 FROM task_runs rejected
          WHERE rejected.tenant_id = basis.tenant_id
            AND rejected.task_id = basis.task_id
            AND rejected.fingerprint = basis.fingerprint
            AND rejected.result_rejected_at > basis.completed_at))`;
}
