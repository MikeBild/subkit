import { errorFields, logger } from "../logging/index.ts";
import { unregisterAbort } from "./abort.ts";
import type { RunEnv, RunState } from "./run/env.ts";
import { transitionExecution } from "./state.ts";
import type { RunResult } from "./types.ts";

export async function parkForMcpTask(env: RunEnv, state: RunState): Promise<RunResult> {
  const park = state.mcpTaskPark;
  if (!park) throw new Error("parkForMcpTask called without an MCP task park");
  clearTimeout(env.totalTimer);
  unregisterAbort(env.execution_id, env.abort);
  await transitionExecution(env.db, {
    tenant_id: env.tenant_id,
    execution_id: env.execution_id,
    from: ["running"],
    to: "waiting_for_mcp_task",
    set: { heartbeat_at: new Date(env.clock.now()) },
  });
  const { capExternalMcpTaskPollAt, externalMcpTaskForExecutionStep } = await import(
    "../mcp/index.ts"
  );
  const receipt = await externalMcpTaskForExecutionStep(
    env.db,
    env.tenant_id,
    env.execution_id,
    park.step_id,
  );
  if (!receipt) throw new Error("Missing external MCP task receipt");
  const nextPoll = await capExternalMcpTaskPollAt(
    env.db,
    env.tenant_id,
    receipt.id,
    new Date(env.workflowDeadlineMs),
  );
  try {
    const { enqueueExternalMcpTaskPoll } = await import("../queue/index.ts");
    await enqueueExternalMcpTaskPoll(
      { tenant_id: env.tenant_id, external_task_id: receipt.id },
      undefined,
      nextPoll,
    );
  } catch (error) {
    logger.warn({
      module: "execution",
      action: "mcp_task_poll_enqueue_failed",
      execution_id: env.execution_id,
      ...errorFields(error),
    });
  }
  return {
    execution_id: env.execution_id,
    status: "waiting_for_mcp_task",
    output: null,
    error: null,
    steps: state.stepSummaries,
  };
}
