import { and, eq } from "drizzle-orm";
import type { Db } from "../../db/index.ts";
import { externalMcpTasks } from "../../db/index.ts";

export type ExternalMcpTaskStatus =
  | "working"
  | "input_required"
  | "completed"
  | "cancelled"
  | "failed";

export async function persistExternalMcpTask(
  db: Db,
  p: {
    tenant_id: string;
    connector_id: string;
    actor_id?: string | null;
    execution_id: string;
    step_key: string;
    remote_task_id: string;
    status: ExternalMcpTaskStatus;
    poll_interval_ms?: number;
  },
): Promise<string> {
  const [row] = await db
    .insert(externalMcpTasks)
    .values({
      ...p,
      next_poll_at: new Date(Date.now() + Math.max(250, p.poll_interval_ms ?? 2_000)),
      poll_interval_ms: p.poll_interval_ms ?? 2_000,
    })
    .onConflictDoNothing()
    .returning({ id: externalMcpTasks.id });
  if (row) return row.id;
  const existing = await externalMcpTaskForExecutionStep(
    db,
    p.tenant_id,
    p.execution_id,
    p.step_key,
  );
  if (!existing || existing.remote_task_id !== p.remote_task_id)
    throw new Error("external MCP task handle conflict");
  return existing.id;
}

export async function externalMcpTaskForExecutionStep(
  db: Db,
  tenant_id: string,
  execution_id: string,
  step_key: string,
) {
  const [row] = await db
    .select()
    .from(externalMcpTasks)
    .where(
      and(
        eq(externalMcpTasks.tenant_id, tenant_id),
        eq(externalMcpTasks.execution_id, execution_id),
        eq(externalMcpTasks.step_key, step_key),
      ),
    )
    .limit(1);
  return row ?? null;
}
