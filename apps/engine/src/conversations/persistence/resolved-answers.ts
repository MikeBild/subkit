import { HANDOVER_CARD_KIND } from "@shared/device/handover-card.ts";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { conversationElicitations, conversationToolCalls, type Executor } from "../../db/index.ts";

export interface ResolvedAnswerRow {
  tool_name: string;
  summary: string;
  input: unknown;
  output: unknown;
}

export async function answersSinceLastAuthoring(
  db: Executor,
  scope: { tenant_id: string; conversation_id: string },
  options: { authoring_tools: readonly string[]; answer_tools: readonly string[]; limit: number },
): Promise<ResolvedAnswerRow[]> {
  const [authored] = await db
    .select({ at: conversationToolCalls.created_at })
    .from(conversationToolCalls)
    .where(
      and(
        eq(conversationToolCalls.tenant_id, scope.tenant_id),
        eq(conversationToolCalls.conversation_id, scope.conversation_id),
        inArray(conversationToolCalls.tool, [...options.authoring_tools]),
      ),
    )
    .orderBy(desc(conversationToolCalls.created_at))
    .limit(1);
  const answeredAt = sql`coalesce(${conversationElicitations.decided_at}, ${conversationElicitations.updated_at})`;
  const rows = await db
    .select({
      tool_name: conversationElicitations.tool_name,
      summary: conversationElicitations.summary,
      input: conversationElicitations.input,
      output: conversationElicitations.output,
    })
    .from(conversationElicitations)
    .where(
      and(
        eq(conversationElicitations.tenant_id, scope.tenant_id),
        eq(conversationElicitations.conversation_id, scope.conversation_id),
        eq(conversationElicitations.status, "resolved"),
        inArray(conversationElicitations.tool_name, [...options.answer_tools]),
        sql`${conversationElicitations.input} ->> 'kind' IS DISTINCT FROM ${HANDOVER_CARD_KIND}`,
        ...(authored ? [sql`${answeredAt} > ${authored.at}`] : []),
      ),
    )
    .orderBy(desc(answeredAt))
    .limit(options.limit);
  return rows.reverse();
}
