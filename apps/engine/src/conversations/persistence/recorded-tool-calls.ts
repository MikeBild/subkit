import { and, asc, eq } from "drizzle-orm";
import { conversationToolCalls, type Executor } from "../../db/index.ts";
import { redactToolArgsForPersist } from "../tools/sdk-wrap/redact-tool-args.ts";

export interface RecordedToolCall {
  readonly tool: string;
  readonly input: unknown;
  readonly outcome: string | null;
  readonly created_at: Date;
}

export async function listRecordedToolCalls(
  db: Executor,
  tenant_id: string,
  conversation_id: string,
): Promise<RecordedToolCall[]> {
  const rows = await db
    .select({
      tool: conversationToolCalls.tool,
      input: conversationToolCalls.input,
      outcome: conversationToolCalls.outcome,
      created_at: conversationToolCalls.created_at,
    })
    .from(conversationToolCalls)
    .where(
      and(
        eq(conversationToolCalls.tenant_id, tenant_id),
        eq(conversationToolCalls.conversation_id, conversation_id),
      ),
    )
    .orderBy(asc(conversationToolCalls.created_at), asc(conversationToolCalls.id));
  return rows.map((row) => ({ ...row, input: redactToolArgsForPersist(row.tool, row.input) }));
}
