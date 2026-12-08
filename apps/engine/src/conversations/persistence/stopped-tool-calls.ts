import { and, eq, gte, isNull, notExists, sql } from "drizzle-orm";
import {
  conversationElicitations,
  conversationToolCalls,
  conversationTurns,
  type Executor,
} from "../../db/index.ts";
import { CONVERSATION_CANCELLED_REASON } from "../abort.ts";

const STOPPED_TOOL_OUTPUT = {
  ok: false,
  error: CONVERSATION_CANCELLED_REASON,
  error_code: CONVERSATION_CANCELLED_REASON,
  message: "The person stopped this step before it finished.",
} as const;

export async function closeStoppedToolCalls(
  db: Executor,
  tenantId: string,
  conversationId: string,
  turnId: string,
): Promise<string[]> {
  const [turn] = await db
    .select({ created_at: conversationTurns.created_at })
    .from(conversationTurns)
    .where(
      and(
        eq(conversationTurns.tenant_id, tenantId),
        eq(conversationTurns.conversation_id, conversationId),
        eq(conversationTurns.id, turnId),
      ),
    )
    .limit(1);
  if (!turn) return [];
  const rows = await db
    .update(conversationToolCalls)
    .set({ output: { ...STOPPED_TOOL_OUTPUT }, outcome: "error" })
    .where(
      and(
        eq(conversationToolCalls.tenant_id, tenantId),
        eq(conversationToolCalls.conversation_id, conversationId),
        gte(conversationToolCalls.created_at, turn.created_at),
        isNull(conversationToolCalls.output),
        isNull(conversationToolCalls.outcome),
        notExists(
          db
            .select({ one: sql`1` })
            .from(conversationElicitations)
            .where(
              and(
                eq(conversationElicitations.tenant_id, tenantId),
                eq(conversationElicitations.tool_call_id, conversationToolCalls.id),
                eq(conversationElicitations.status, "pending"),
              ),
            ),
        ),
      ),
    )
    .returning({ id: conversationToolCalls.id });
  return rows.map((row) => row.id);
}
