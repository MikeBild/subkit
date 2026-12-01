import { randomUUID } from "node:crypto";
import type { PgBoss } from "pg-boss";
import type { Db } from "../../db/index.ts";
import { errorFields, logger } from "../../logging/index.ts";
import { enqueueHostedWork } from "../hosted-work.ts";
import {
  claimTaskPoll,
  dueTaskPolls,
  retryTaskPoll,
  saveTaskPoll,
  timeoutTaskPoll,
} from "../persistence/mcp-task-poll.ts";
import { EXECUTION_RUN_QUEUE, MCP_TASK_POLL_QUEUE, type McpTaskPollJob } from "../queues.ts";

export async function registerMcpTaskPollHandler(p: { boss: PgBoss; db: Db }): Promise<string> {
  await enqueueDueMcpTaskPolls(p.db, p.boss);
  return await p.boss.work<McpTaskPollJob>(
    MCP_TASK_POLL_QUEUE,
    { batchSize: 1, localConcurrency: 4, pollingIntervalSeconds: 1 },
    async (jobs) => {
      for (const job of jobs) await pollOne(p.db, p.boss, job.data);
    },
  );
}

export async function enqueueExternalMcpTaskPoll(
  job: McpTaskPollJob,
  boss?: PgBoss,
  due?: Date,
): Promise<void> {
  const queue = boss ?? (await import("../boss.ts")).getBoss();
  await queue.send(MCP_TASK_POLL_QUEUE, job, {
    ...(due ? { startAfter: due } : {}),
    singletonKey: `external-mcp-task:${job.external_task_id}`,
    singletonSeconds: 60,
  });
}

export async function enqueueDueMcpTaskPolls(db: Db, boss: PgBoss): Promise<number> {
  const rows = await dueTaskPolls(db);
  for (const row of rows)
    await enqueueExternalMcpTaskPoll({ tenant_id: row.tenant_id, external_task_id: row.id }, boss);
  return rows.length;
}

export async function pollOne(db: Db, boss: PgBoss, job: McpTaskPollJob): Promise<void> {
  const token = randomUUID();
  const now = new Date();
  const row = await claimTaskPoll(db, job, token, now);
  if (!row) return;
  const deadline = row.deadline_at;
  const target = {
    db,
    tenant_id: row.tenant_id,
    connector_id: row.connector_id,
    task_id: row.remote_task_id,
    actor_id: row.actor_id,
    environment: row.execution_mode,
  };
  const client = import("../../mcp/index.ts");
  const expire = async (at: Date) => {
    if (!(await timeoutTaskPoll(db, row, token, at))) return;
    try {
      await (await client).cancelRemoteMcpTask(target);
    } catch (error) {
      logger.warn({
        module: "queue",
        action: "mcp_task_timeout_cancel_failed",
        external_task_id: job.external_task_id,
        ...errorFields(error),
      });
    }
  };
  try {
    const { getRemoteMcpTask, cancelRemoteMcpTask } = await client;
    if (deadline && now >= deadline) return await expire(now);
    let remote = await getRemoteMcpTask({
      ...target,
      ...(deadline ? { timeout_ms: Math.max(1, deadline.getTime() - Date.now()) } : {}),
    });
    if (row.cancelled_at && (remote.status === "working" || remote.status === "input_required")) {
      const cancellation = await cancelRemoteMcpTask(target);
      if (
        cancellation.status === "completed" ||
        cancellation.status === "failed" ||
        cancellation.status === "cancelled"
      )
        remote = cancellation;
    }
    const status = typeof remote.status === "string" ? remote.status : "working";
    const terminal = ["completed", "failed", "cancelled"].includes(status);
    const interval =
      typeof remote.pollIntervalMs === "number"
        ? Math.max(250, Math.min(2_147_483_647, remote.pollIntervalMs))
        : 2_000;
    const received = new Date();
    if (deadline && received >= deadline) return await expire(received);
    const pending = await saveTaskPoll(
      db,
      row,
      token,
      remote,
      status,
      interval,
      terminal,
      async (tx, workflowId) => {
        await enqueueHostedWork(tx, boss, "execution", EXECUTION_RUN_QUEUE, {
          tenant_id: row.tenant_id,
          workflow_id: workflowId,
          execution_id: row.execution_id,
        });
      },
    );
    if (pending) await boss.send(MCP_TASK_POLL_QUEUE, job, { startAfter: pending });
  } catch (error) {
    const retryNow = new Date();
    if (deadline && retryNow >= deadline) {
      await expire(retryNow);
    } else {
      await retryTaskPoll(db, job, token, deadline, retryNow);
    }
    throw error;
  }
}
