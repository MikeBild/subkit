import { and, eq, sql } from "drizzle-orm";
import { type ChatCardRow, chatCards, type Executor, executions } from "../../db/index.ts";
import {
  type ExecutionStatus,
  isTerminalExecutionStatus,
  RUN_RESULT_SUBJECT,
  settleRunResultCard,
} from "../../execution/index.ts";
import { errorFields, logger } from "../../logging/index.ts";
import { findCardBySubject } from "./persistence/store.ts";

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

async function openCard(
  exec: Executor,
  p: { tenant_id: string; conversation_id: string; subject: RunResultSubject },
): Promise<ChatCardRow | null> {
  await exec
    .insert(chatCards)
    .values({
      tenant_id: p.tenant_id,
      conversation_id: p.conversation_id,
      kind: "result",
      payload: runResultPayload(p.subject),
      subject_type: RUN_RESULT_SUBJECT,
      subject_id: p.subject.execution_id,
    })
    .onConflictDoNothing({
      target: [chatCards.tenant_id, chatCards.subject_type, chatCards.subject_id],
      where: sql`${chatCards.subject_type} = 'execution'`,
    });
  const [run] = await exec
    .select({ status: executions.status })
    .from(executions)
    .where(and(eq(executions.tenant_id, p.tenant_id), eq(executions.id, p.subject.execution_id)))
    .limit(1);
  if (run && isTerminalExecutionStatus(run.status))
    await settleRunResultCard(exec, {
      tenant_id: p.tenant_id,
      execution_id: p.subject.execution_id,
      status: run.status,
    });
  return findCardBySubject(exec, {
    tenant_id: p.tenant_id,
    subject_type: RUN_RESULT_SUBJECT,
    subject_id: p.subject.execution_id,
  });
}

export async function openRunResultCard(
  exec: Executor,
  p: { tenant_id: string; conversation_id: string; subject: RunResultSubject },
): Promise<ChatCardRow | null> {
  if (!p.conversation_id) return null;
  try {
    return await exec.transaction((tx) => openCard(tx, p));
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
