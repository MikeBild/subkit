import { and, eq, isNotNull, isNull, lt, lte, or, sql } from "drizzle-orm";
import {
  type Db,
  type Executor,
  executions,
  externalMcpTasks,
  workflowVersions,
} from "../../db/index.ts";
import {
  finalizeExecutionInTransaction,
  finishWaitingMcpSteps,
  settleExternalMcpStep,
  transitionExecution,
  WORKFLOW_TIMEOUT_DEFAULT_MS,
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
    .select({
      execution_mode: executions.execution_mode,
      started_at: executions.started_at,
      workflow_timeout_ms: sql<
        number | null
      >`NULLIF(${workflowVersions.dag}->>'timeout_ms', '')::int`,
    })
    .from(executions)
    .leftJoin(
      workflowVersions,
      and(
        eq(workflowVersions.tenant_id, executions.tenant_id),
        eq(workflowVersions.id, executions.workflow_version_id),
      ),
    )
    .where(and(eq(executions.tenant_id, row.tenant_id), eq(executions.id, row.execution_id)))
    .limit(1);
  if (!execution) throw new Error("external MCP task execution is unavailable");
  const timeout = execution.workflow_timeout_ms ?? WORKFLOW_TIMEOUT_DEFAULT_MS;
  return {
    ...row,
    execution_mode: execution.execution_mode,
    deadline_at:
      !row.cancelled_at && execution.started_at
        ? new Date(execution.started_at.getTime() + timeout)
        : null,
  };
}

type ClaimedTaskPoll = typeof externalMcpTasks.$inferSelect & {
  execution_mode: "dev" | "prod";
  deadline_at: Date | null;
};

export async function timeoutTaskPoll(
  db: Db,
  row: ClaimedTaskPoll,
  token: string,
  now: Date,
): Promise<boolean> {
  let afterCommit: ((db: Db) => Promise<void>) | undefined;
  const timedOut = await db.transaction(async (tx) => {
    const [task] = await tx
      .select({ id: externalMcpTasks.id })
      .from(externalMcpTasks)
      .where(
        and(
          eq(externalMcpTasks.tenant_id, row.tenant_id),
          eq(externalMcpTasks.id, row.id),
          eq(externalMcpTasks.lease_token, token),
          isNull(externalMcpTasks.cancelled_at),
        ),
      )
      .for("update")
      .limit(1);
    if (!task) return false;
    const [execution] = await tx
      .select({ status: executions.status, abort_requested_at: executions.abort_requested_at })
      .from(executions)
      .where(and(eq(executions.tenant_id, row.tenant_id), eq(executions.id, row.execution_id)))
      .for("update")
      .limit(1);
    if (execution?.status !== "waiting_for_mcp_task" || execution.abort_requested_at !== null)
      return false;
    const [claimed] = await tx
      .update(externalMcpTasks)
      .set({
        status: "timed_out",
        next_poll_at: null,
        lease_token: null,
        lease_until: null,
        updated_at: now,
      })
      .where(
        and(
          eq(externalMcpTasks.id, row.id),
          eq(externalMcpTasks.lease_token, token),
          isNull(externalMcpTasks.cancelled_at),
        ),
      )
      .returning({ id: externalMcpTasks.id });
    if (!claimed) return false;
    const error = {
      code: "workflow_timeout",
      message: "Workflow deadline expired while waiting for an external MCP task",
    };
    await finishWaitingMcpSteps(tx, {
      tenant_id: row.tenant_id,
      execution_id: row.execution_id,
      step_key: row.step_key,
      now,
      status: "timed_out",
      error,
    });
    return await finalizeExecutionInTransaction(
      tx,
      row.tenant_id,
      row.execution_id,
      { type: "timed_out" },
      {
        failure: {
          step_id: row.step_key,
          error_code: error.code,
          error_message: error.message,
        },
        output_contract: "none",
      },
      (effect) => {
        afterCommit = effect;
      },
    );
  });
  await afterCommit?.(db);
  return timedOut;
}

export async function retryTaskPoll(
  db: Db,
  job: McpTaskPollJob,
  token: string,
  deadline_at: Date | null,
  now: Date = new Date(),
) {
  const retryAt = new Date(
    Math.min(now.getTime() + 5_000, deadline_at?.getTime() ?? Number.POSITIVE_INFINITY),
  );
  await db
    .update(externalMcpTasks)
    .set({ lease_token: null, lease_until: null, next_poll_at: retryAt })
    .where(
      and(
        eq(externalMcpTasks.tenant_id, job.tenant_id),
        eq(externalMcpTasks.id, job.external_task_id),
        eq(externalMcpTasks.lease_token, token),
      ),
    );
  return retryAt;
}

export async function saveTaskPoll(
  db: Db,
  row: ClaimedTaskPoll,
  token: string,
  remote: Record<string, unknown>,
  status: string,
  interval: number,
  terminal: boolean,
  enqueue: (tx: Executor, workflowId: string) => Promise<void>,
) {
  const now = new Date();
  const nextPollAt = row.deadline_at
    ? new Date(Math.min(now.getTime() + Math.max(250, interval), row.deadline_at.getTime()))
    : new Date(now.getTime() + Math.max(250, interval));
  let afterCommit: ((db: Db) => Promise<void>) | undefined;
  const pending = await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(externalMcpTasks)
      .set({
        status,
        input_requests: status === "input_required" ? (remote.inputRequests ?? null) : null,
        poll_interval_ms: interval,
        next_poll_at: terminal ? null : nextPollAt,
        lease_token: null,
        lease_until: null,
        updated_at: now,
      })
      .where(and(eq(externalMcpTasks.id, row.id), eq(externalMcpTasks.lease_token, token)))
      .returning({ id: externalMcpTasks.id });
    if (!updated) return false;
    if (row.cancelled_at) return terminal ? false : nextPollAt;
    const [execution] = await tx
      .select({ status: executions.status, abort_requested_at: executions.abort_requested_at })
      .from(executions)
      .where(and(eq(executions.tenant_id, row.tenant_id), eq(executions.id, row.execution_id)))
      .for("update")
      .limit(1);
    if (execution?.status !== "waiting_for_mcp_task" || execution.abort_requested_at !== null)
      return false;
    if (!terminal) return nextPollAt;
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
