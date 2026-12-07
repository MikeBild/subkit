import type { ChatCardRow, Executor } from "../../db/index.ts";
import { type ExecutionStatus, isTerminalExecutionStatus } from "../../execution/index.ts";
import { errorFields, logger } from "../../logging/index.ts";
import { openRunResultRow } from "./persistence/run-result-rows.ts";

export type RunResultPhase = "running" | "final";

export interface RunResultSubject {
  readonly execution_id: string;
  readonly workflow_id: string | null;
  readonly workflow_name: string | null;
  readonly environment: string;
  readonly status: ExecutionStatus;
}

export function runResultPhase(status: ExecutionStatus): RunResultPhase {
  return isTerminalExecutionStatus(status) ? "final" : "running";
}

export function runResultPayload(subject: RunResultSubject): Record<string, unknown> {
  return {
    execution_id: subject.execution_id,
    workflow_id: subject.workflow_id,
    workflow_name: subject.workflow_name,
    environment: subject.environment,
    status: subject.status,
    phase: runResultPhase(subject.status),
  };
}

export async function openRunResultCard(
  exec: Executor,
  p: { tenant_id: string; conversation_id: string; subject: RunResultSubject },
): Promise<ChatCardRow | null> {
  if (!p.conversation_id) return null;
  try {
    return await exec.transaction((tx) =>
      openRunResultRow(tx, {
        tenant_id: p.tenant_id,
        conversation_id: p.conversation_id,
        execution_id: p.subject.execution_id,
        payload: runResultPayload(p.subject),
      }),
    );
  } catch (error) {
    logger.warn({
      module: "conversation_cards",
      action: "run_result_card.open_failed",
      msg: "the result card of a chat run could not be stored; the run itself is unaffected",
      tenant_id: p.tenant_id,
      conversation_id: p.conversation_id,
      execution_id: p.subject.execution_id,
      ...errorFields(error),
    });
    return null;
  }
}
