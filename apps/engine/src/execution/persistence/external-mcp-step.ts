import { and, eq, sql } from "drizzle-orm";
import {
  type Db,
  type Executor,
  executionSteps,
  executions,
  type externalMcpTasks,
  workflowVersions,
  writeEvent,
} from "../../db/index.ts";
import { executableDefinition, type StepDef } from "../../workflows/index.ts";
import { decideStepFailure } from "../core/run.ts";
import { isSensitivePayload } from "../sensitive-payload.ts";
import { finalizeStepRow } from "../state.ts";
import {
  applyRequestStateWrite,
  persistStepResultOutput,
  processStepResultOutput,
} from "../step-runner.ts";
import { mcpRemoteErrorResult } from "../steps/request/mcp-retry.ts";
import type { StepResult } from "../types.ts";

function toolOutput(result: unknown) {
  if (!result || typeof result !== "object" || !("content" in result)) return null;
  return {
    content: result.content,
    structured_content: "structuredContent" in result ? result.structuredContent : null,
  };
}

function terminalRequestMeta(
  request_meta: unknown,
  remote: Record<string, unknown>,
  status: string,
): NonNullable<StepResult["request_meta"]> | null {
  if (!request_meta || typeof request_meta !== "object") return null;
  const meta = request_meta as Record<string, unknown>;
  if (meta.driver !== "mcp") return request_meta as NonNullable<StepResult["request_meta"]>;
  const extras =
    meta.extras && typeof meta.extras === "object"
      ? { ...(meta.extras as Record<string, unknown>) }
      : undefined;
  const task = extras?.external_mcp_task;
  if (task && typeof task === "object") {
    extras!.external_mcp_task = { ...(task as Record<string, unknown>), status };
  }
  return {
    ...meta,
    bytes_in: Buffer.byteLength(JSON.stringify(remote.result) ?? "null", "utf8"),
    ...(extras ? { extras } : {}),
  } as NonNullable<StepResult["request_meta"]>;
}

export async function settleExternalMcpStep(
  tx: Executor,
  row: typeof externalMcpTasks.$inferSelect,
  remote: Record<string, unknown>,
  status: string,
): Promise<{
  succeeded: boolean;
  continued: boolean;
  error: { step_id: string; error_code: string; error_message: string } | null;
}> {
  const [persisted] = await tx
    .select({
      step_row_id: executionSteps.id,
      dag: workflowVersions.dag,
      input: executions.input,
      workflow_id: executions.workflow_id,
      started_at: executionSteps.started_at,
      request_meta: executionSteps.request_meta,
      retry_count: executionSteps.retry_count,
    })
    .from(executionSteps)
    .innerJoin(
      executions,
      and(
        eq(executions.tenant_id, executionSteps.tenant_id),
        eq(executions.id, executionSteps.execution_id),
      ),
    )
    .leftJoin(
      workflowVersions,
      and(
        eq(workflowVersions.tenant_id, executions.tenant_id),
        eq(workflowVersions.id, executions.workflow_version_id),
      ),
    )
    .where(
      and(
        eq(executionSteps.tenant_id, row.tenant_id),
        eq(executionSteps.execution_id, row.execution_id),
        eq(executionSteps.step_key, row.step_key),
        eq(executionSteps.status, "waiting_for_mcp_task"),
      ),
    )
    .limit(1);
  if (!persisted) throw new Error("MCP task step is not waiting");
  const fallbackError = {
    step_id: row.step_key,
    error_code: status === "cancelled" ? "mcp_task_cancelled" : "mcp_task_failed",
    error_message:
      status === "cancelled" ? "External MCP task was cancelled" : "External MCP task failed",
  };
  let step: StepDef | undefined;
  try {
    step = persisted.dag
      ? executableDefinition(persisted.dag).steps.find((candidate) => candidate.id === row.step_key)
      : undefined;
  } catch {
    step = undefined;
  }
  if (step?.kind !== "request") {
    const error = {
      step_id: row.step_key,
      error_code: "mcp_task_definition_unavailable",
      error_message: "The external MCP task completed but its step definition is unavailable",
    };
    await finalizeStepRow(
      tx,
      persisted.step_row_id,
      "failed",
      {
        status: "failed",
        retry_count: 0,
        duration_ms: 0,
        error: { code: error.error_code, message: error.error_message },
      },
      {
        tenant_id: row.tenant_id,
        output_preview: null,
        result_preview: null,
        result_storage_uri: null,
        expected_statuses: ["waiting_for_mcp_task"],
      },
    );
    return { succeeded: false, continued: false, error };
  }
  const duration_ms = Math.max(0, Date.now() - (persisted.started_at?.getTime() ?? Date.now()));
  const output = toolOutput(remote.result);
  const request_meta = terminalRequestMeta(persisted.request_meta, remote, status);
  const isRemoteError =
    typeof remote.result === "object" &&
    remote.result !== null &&
    "isError" in remote.result &&
    remote.result.isError === true;
  let initial: StepResult =
    status === "completed"
      ? isRemoteError
        ? mcpRemoteErrorResult({
            step,
            operation: "tools/call",
            content: output?.content ?? remote.result,
            output,
            retry_count: persisted.retry_count,
            duration_ms,
            request_meta,
          })
        : {
            status: "succeeded",
            retry_count: persisted.retry_count,
            duration_ms,
            output,
            request_meta,
          }
      : {
          status: "failed",
          retry_count: persisted.retry_count,
          duration_ms,
          request_meta,
          error: { code: fallbackError.error_code, message: fallbackError.error_message },
        };
  if (initial.status === "succeeded" && persisted.workflow_id !== null) {
    const stateWrite = await applyRequestStateWrite(tx, {
      tenant_id: row.tenant_id,
      workflow_id: persisted.workflow_id,
      execution_id: row.execution_id,
      step,
      output: initial.output,
    });
    if (stateWrite.error) initial = { ...initial, status: "failed", error: stateWrite.error };
  }
  const processed = processStepResultOutput(step, initial);
  await persistStepResultOutput(tx as Db, {
    tenant_id: row.tenant_id,
    execution_id: row.execution_id,
    execution_privacy: isSensitivePayload(persisted.input) ? "sensitive" : undefined,
    step_row_id: persisted.step_row_id,
    result: processed.result,
    expected_statuses: ["waiting_for_mcp_task"],
  });
  const error = processed.result.error
    ? {
        step_id: row.step_key,
        error_code: processed.result.error.code,
        error_message: processed.result.error.message,
      }
    : null;
  return {
    succeeded: processed.result.status === "succeeded",
    continued:
      processed.result.status !== "succeeded" &&
      decideStepFailure(step, processed.result.status, processed.result.error).kind === "continue",
    error,
  };
}

export async function finishWaitingMcpSteps(
  tx: Executor,
  params: {
    tenant_id: string;
    execution_id: string;
    step_key?: string;
    now: Date;
    status: "aborted" | "timed_out";
    error: { code: string; message: string };
  },
) {
  const { tenant_id, execution_id, step_key, now, status, error } = params;
  const steps = await tx
    .update(executionSteps)
    .set({
      status,
      finished_at: now,
      duration_ms: sql<number>`CASE
          WHEN ${executionSteps.started_at} IS NULL THEN NULL
          ELSE LEAST(2147483647, GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (${now} - ${executionSteps.started_at})) * 1000)))::int
        END`,
      error,
    })
    .where(
      and(
        eq(executionSteps.tenant_id, tenant_id),
        eq(executionSteps.execution_id, execution_id),
        eq(executionSteps.status, "waiting_for_mcp_task"),
        step_key === undefined ? undefined : eq(executionSteps.step_key, step_key),
      ),
    )
    .returning({
      step_key: executionSteps.step_key,
      step_index: executionSteps.step_index,
      kind: executionSteps.kind,
      duration_ms: executionSteps.duration_ms,
    });
  for (const step of steps) {
    await writeEvent(tx, {
      tenant_id,
      channel: "execution.status",
      type: "execution.step.finished",
      payload: {
        execution_id,
        step_key: step.step_key,
        step_index: step.step_index,
        kind: step.kind,
        status,
        duration_ms: step.duration_ms,
        error_code: error.code,
      },
    });
  }
}
