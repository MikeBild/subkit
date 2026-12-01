import { and, eq } from "drizzle-orm";
import {
  type Db,
  type Executor,
  executionSteps,
  executions,
  type externalMcpTasks,
  workflowVersions,
} from "../../db/index.ts";
import { executableDefinition, type StepDef } from "../../workflows/index.ts";
import { decideStepFailure } from "../core/run.ts";
import { maybeOffload, previewOf } from "../offload.ts";
import { isSensitivePayload } from "../sensitive-payload.ts";
import { finalizeStepRow } from "../state.ts";
import { processStepResultOutput } from "../step-runner.ts";
import type { StepResult } from "../types.ts";

function toolOutput(result: unknown) {
  if (!result || typeof result !== "object" || !("content" in result)) return null;
  return {
    content: result.content,
    structured_content: "structuredContent" in result ? result.structuredContent : null,
  };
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
      started_at: executionSteps.started_at,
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
  const remoteSucceeded =
    status === "completed" &&
    !(
      typeof remote.result === "object" &&
      remote.result !== null &&
      "isError" in remote.result &&
      remote.result.isError === true
    );
  let step: StepDef | undefined;
  try {
    step = persisted.dag
      ? executableDefinition(persisted.dag).steps.find((candidate) => candidate.id === row.step_key)
      : undefined;
  } catch {
    step = undefined;
  }
  if (!step) {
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
  const initial: StepResult = remoteSucceeded
    ? { status: "succeeded", retry_count: 0, duration_ms, output: toolOutput(remote.result) }
    : {
        status: "failed",
        retry_count: 0,
        duration_ms,
        error: { code: fallbackError.error_code, message: fallbackError.error_message },
      };
  const processed = processStepResultOutput(step, initial);
  const offload = await maybeOffload(tx as Db, {
    tenant_id: row.tenant_id,
    execution_id: row.execution_id,
    step_id: persisted.step_row_id,
    result: processed.result.output ?? null,
    execution_privacy: isSensitivePayload(persisted.input) ? "sensitive" : undefined,
  });
  await finalizeStepRow(tx, persisted.step_row_id, processed.result.status, processed.result, {
    tenant_id: row.tenant_id,
    output_preview: offload.storage_uri ? null : (processed.result.output ?? null),
    result_preview: offload.preview ?? previewOf(processed.result.output ?? null),
    result_storage_uri: offload.storage_uri,
    result_sha256: offload.sha256,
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
