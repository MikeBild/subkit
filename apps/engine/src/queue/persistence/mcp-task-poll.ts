import { and, eq, isNotNull, isNull, lt, lte, or } from "drizzle-orm";
import { type Db, type Executor, executions, externalMcpTasks } from "../../db/index.ts";
import {
  finalizeExecutionInTransaction,
  settleExternalMcpStep,
  transitionExecution,
} from "../../execution/index.ts";
import type { McpTaskPollJob } from "../queues.ts";

const LEASE_MS = 30_000;

export async function dueTaskPolls(db: Db) {
  // tenant-filter:exempt — The global queue reconciler discovers due jobs and enqueues each with its owning tenant.
  return db
    .select({ id: externalMcpTasks.id, tenant_id: externalMcpTasks.tenant_id })
    .from(externalMcpTasks)
    .where(
      and(isNotNull(externalMcpTasks.next_poll_at), lte(externalMcpTasks.next_poll_at, new Date())),
    )
    .orderBy(externalMcpTasks.next_poll_at)
    .limit(200);
}

export async function claimTaskPoll(db: Db, job: McpTaskPollJob, token: string, now: Date) {
  const [row] = await db
    .update(externalMcpTasks)
    .set({ lease_token: token, lease_until: new Date(now.getTime() + LEASE_MS), updated_at: now })
    .where(
      and(
        eq(externalMcpTasks.id, job.external_task_id),
        isNotNull(externalMcpTasks.next_poll_at),
        eq(externalMcpTasks.tenant_id, job.tenant_id),
        or(isNull(externalMcpTasks.lease_until), lt(externalMcpTasks.lease_until, now)),
      ),
    )
    .returning();
  if (!row) return row;
  const [execution] = await db
    .select({ execution_mode: executions.execution_mode })
    .from(executions)
    .where(and(eq(executions.tenant_id, row.tenant_id), eq(executions.id, row.execution_id)))
    .limit(1);
  if (!execution) throw new Error("external MCP task execution is unavailable");
  return { ...row, execution_mode: execution.execution_mode };
}

export async function retryTaskPoll(db: Db, job: McpTaskPollJob, token: string) {
  await db
    .update(externalMcpTasks)
    .set({ lease_token: null, lease_until: null, next_poll_at: new Date(Date.now() + 5000) })
    .where(
      and(
        eq(externalMcpTasks.tenant_id, job.tenant_id),
        eq(externalMcpTasks.id, job.external_task_id),
        eq(externalMcpTasks.lease_token, token),
      ),
    );
}

export async function saveTaskPoll(
  db: Db,
  row: typeof externalMcpTasks.$inferSelect,
  token: string,
  remote: Record<string, unknown>,
  status: string,
  interval: number,
  terminal: boolean,
  enqueue: (tx: Executor, workflowId: string) => Promise<void>,
) {
  let afterCommit: ((db: Db) => Promise<void>) | undefined;
  const pending = await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(externalMcpTasks)
      .set({
        status,
        input_requests: status === "input_required" ? (remote.inputRequests ?? null) : null,
        poll_interval_ms: interval,
        next_poll_at: terminal ? null : new Date(Date.now() + Math.max(250, interval)),
        lease_token: null,
        lease_until: null,
        updated_at: new Date(),
      })
      .where(and(eq(externalMcpTasks.id, row.id), eq(externalMcpTasks.lease_token, token)))
      .returning({ id: externalMcpTasks.id });
    if (!updated) return false;
    if (!terminal) return true;
    if (row.cancelled_at) return false;
    const settled = await settleExternalMcpStep(tx, row, remote, status);
    if (settled.succeeded || settled.continued) {
      const run = await transitionExecution(tx, {
        tenant_id: row.tenant_id,
        execution_id: row.execution_id,
        from: ["waiting_for_mcp_task"],
        to: "queued",
        set: { heartbeat_at: new Date() },
      });
      if (!run) throw new Error("MCP task execution is not waiting");
      if (run.workflow_id) await enqueue(tx, run.workflow_id);
    } else {
      await finalizeExecutionInTransaction(
        tx,
        row.tenant_id,
        row.execution_id,
        { type: "failed" },
        {
          failure: settled.error,
          output_contract: "none",
        },
        (effect) => {
          afterCommit = effect;
        },
      );
    }
    return false;
  });
  await afterCommit?.(db);
  return pending;
}
