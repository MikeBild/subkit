import { and, eq, sql } from "drizzle-orm";
import type { Executor } from "../../db/client.ts";
import { chatCards } from "../../db/schema/index.ts";
import type { TerminalExecutionStatus } from "../core/status.ts";

export const RUN_RESULT_SUBJECT = "execution";

export async function settleRunResultCard(
  exec: Executor,
  p: { tenant_id: string; execution_id: string; status: TerminalExecutionStatus; now?: Date },
): Promise<boolean> {
  const now = p.now ?? new Date();
  const final = JSON.stringify({ status: p.status, phase: "final" });
  const rows = await exec
    .update(chatCards)
    .set({
      payload: sql`${chatCards.payload} || ${final}::jsonb`,
      state: "fulfilled",
      reason: "run_finished",
      resolved_at: now,
      updated_at: now,
    })
    .where(
      and(
        eq(chatCards.tenant_id, p.tenant_id),
        eq(chatCards.subject_type, RUN_RESULT_SUBJECT),
        eq(chatCards.subject_id, p.execution_id),
        eq(chatCards.kind, "result"),
        eq(chatCards.state, "open"),
      ),
    )
    .returning({ id: chatCards.id });
  return rows.length > 0;
}
