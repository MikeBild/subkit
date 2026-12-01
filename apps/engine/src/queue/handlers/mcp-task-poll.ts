import { randomUUID } from "node:crypto";
import type { PgBoss } from "pg-boss";
import type { Db } from "../../db/index.ts";
import { enqueueHostedWork } from "../hosted-work.ts";
import {
  claimTaskPoll,
  dueTaskPolls,
  retryTaskPoll,
  saveTaskPoll,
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
  try {
    const { getRemoteMcpTask, cancelRemoteMcpTask } = await import("../../mcp/index.ts");
    const target = {
      db,
      tenant_id: row.tenant_id,
      connector_id: row.connector_id,
      task_id: row.remote_task_id,
      actor_id: row.actor_id,
      environment: row.execution_mode,
    };
    const remote = await getRemoteMcpTask(target);
    if (row.cancelled_at && (remote.status === "working" || remote.status === "input_required")) {
      await cancelRemoteMcpTask(target);
    }
    const status = typeof remote.status === "string" ? remote.status : "working";
    const terminal = ["completed", "failed", "cancelled"].includes(status);
    const interval =
      typeof remote.pollIntervalMs === "number"
        ? Math.max(250, Math.min(2_147_483_647, remote.pollIntervalMs))
        : 2_000;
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
    if (pending) await boss.send(MCP_TASK_POLL_QUEUE, job, { startAfter: interval / 1000 });
  } catch (error) {
    await retryTaskPoll(db, job, token);
    throw error;
  }
}
