import { and, desc, eq, inArray, ne } from "drizzle-orm";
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

export interface CorrelatedConversation {
  conversation_id: string;
  title: string | null;
  status: "active" | "awaiting_input" | "committed";
  target_workflow_id: string | null;
  target_connector_id: string | null;
}

export async function conversationByCorrelationKey(
  exec: Executor,
  p: { tenant_id: string; owner_id: string; correlation_key: string },
): Promise<CorrelatedConversation | null> {
  const [row] = await exec
    .select({
      id: conversations.id,
      title: conversations.title,
      status: conversations.status,
      target_workflow_id: conversations.target_workflow_id,
      target_connector_id: conversations.target_connector_id,
    })
    .from(conversations)
    .where(
      and(
        eq(conversations.tenant_id, p.tenant_id),
        eq(conversations.owner_id, p.owner_id),
        eq(conversations.correlation_key, p.correlation_key),
        ne(conversations.status, "abandoned"),
      ),
    )
    .limit(1);
  if (!row) return null;
  return {
    conversation_id: row.id,
    title: row.title,
    status: row.status as CorrelatedConversation["status"],
    target_workflow_id: row.target_workflow_id,
    target_connector_id: row.target_connector_id,
  };
}

const CORRELATION_KEY_INDEX = "conversations_owner_correlation_key";

export class CorrelationKeyTakenError extends Error {
  readonly code = "correlation_key_taken";
  constructor() {
    super("Another conversation already holds this correlation key.");
  }
}

export function isCorrelationKeyViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current && typeof current === "object"; depth += 1) {
    const { code, constraint, cause } = current as {
      code?: unknown;
      constraint?: unknown;
      cause?: unknown;
    };
    if (code === "23505" && constraint === CORRELATION_KEY_INDEX) return true;
    current = cause;
  }
  return false;
}
