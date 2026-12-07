import { and, eq, sql } from "drizzle-orm";
import { type ChatCardRow, chatCards, type Executor, executions } from "../../../db/index.ts";
import {
  isTerminalExecutionStatus,
  RUN_RESULT_SUBJECT,
  settleRunResultCard,
} from "../../../execution/index.ts";
import { findCardBySubject } from "./store.ts";

export async function openRunResultRow(
  exec: Executor,
  p: {
    tenant_id: string;
    conversation_id: string;
    execution_id: string;
    payload: Record<string, unknown>;
  },
): Promise<ChatCardRow | null> {
  await exec
    .insert(chatCards)
    .values({
      tenant_id: p.tenant_id,
      conversation_id: p.conversation_id,
      kind: "result",
      payload: p.payload,
      subject_type: RUN_RESULT_SUBJECT,
      subject_id: p.execution_id,
    })
    .onConflictDoNothing({
      target: [chatCards.tenant_id, chatCards.subject_type, chatCards.subject_id],
      where: sql`${chatCards.subject_type} = 'execution'`,
    });
  const [run] = await exec
    .select({ status: executions.status })
    .from(executions)
    .where(and(eq(executions.tenant_id, p.tenant_id), eq(executions.id, p.execution_id)))
    .limit(1);
  if (run && isTerminalExecutionStatus(run.status))
    await settleRunResultCard(exec, {
      tenant_id: p.tenant_id,
      execution_id: p.execution_id,
      status: run.status,
    });
  return findCardBySubject(exec, {
    tenant_id: p.tenant_id,
    subject_type: RUN_RESULT_SUBJECT,
    subject_id: p.execution_id,
  });
}
