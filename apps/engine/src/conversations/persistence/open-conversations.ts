import { and, desc, eq, inArray } from "drizzle-orm";
import { conversations, type Executor, notTaskRunConversation } from "../../db/index.ts";

export const OPEN_CONVERSATION_STATUSES = ["active", "awaiting_input"] as const;

export type OpenConversationStatus = (typeof OPEN_CONVERSATION_STATUSES)[number];

export interface OpenConversation {
  conversation_id: string;
  title: string | null;
  status: OpenConversationStatus;
  updated_at: string;
}

export async function openConversationsForWorkflow(
  exec: Executor,
  p: { tenant_id: string; owner_id: string; workflow_id: string; limit?: number },
): Promise<OpenConversation[]> {
  const rows = await exec
    .select({
      id: conversations.id,
      title: conversations.title,
      status: conversations.status,
      updated_at: conversations.updated_at,
    })
    .from(conversations)
    .where(
      and(
        eq(conversations.tenant_id, p.tenant_id),
        eq(conversations.owner_id, p.owner_id),
        eq(conversations.target_workflow_id, p.workflow_id),
        inArray(conversations.status, [...OPEN_CONVERSATION_STATUSES]),
        notTaskRunConversation(),
      ),
    )
    .orderBy(desc(conversations.updated_at))
    .limit(Math.min(Math.max(1, p.limit ?? 3), 10));
  return rows.map((row) => ({
    conversation_id: row.id,
    title: row.title,
    status: row.status as OpenConversationStatus,
    updated_at: row.updated_at.toISOString(),
  }));
}
