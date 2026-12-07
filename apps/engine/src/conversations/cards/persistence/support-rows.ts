import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import {
  chatCards,
  conversationElicitations,
  conversations,
  conversationTurns,
  type Executor,
  roles,
  users,
  workflows,
} from "../../../db/index.ts";

export async function installedWorkflowRow(exec: Executor, tenant_id: string, slug: string) {
  const [row] = await exec
    .select({ id: workflows.id, version_id: workflows.current_version_id })
    .from(workflows)
    .where(
      and(
        eq(workflows.tenant_id, tenant_id),
        eq(workflows.slug, slug),
        eq(workflows.lifecycle, "active"),
        isNotNull(workflows.current_version_id),
      ),
    )
    .limit(1);
  return row?.version_id ? { id: row.id, version_id: row.version_id } : null;
}

export async function activeUserRow(exec: Executor, tenant_id: string, user_id: string) {
  const [row] = await exec
    .select({
      role: roles.name,
      email: users.email,
      status: users.status,
      deleted: users.deleted_at,
    })
    .from(users)
    .leftJoin(roles, eq(roles.id, users.role_id))
    .where(and(eq(users.tenant_id, tenant_id), eq(users.id, user_id)))
    .limit(1);
  if (!row?.role || row.deleted !== null || row.status !== "active") return null;
  return { role: row.role, email: row.email };
}

export function dueRelayedSupportCards(
  exec: Executor,
  p: { relay: string; subject_type: string; due: string; limit: number },
) {
  // tenant-filter:exempt — the scheduler polls relayed support requests of every workspace; each row carries its tenant_id and every later read and write is scoped to it.
  return exec
    .select({
      id: chatCards.id,
      tenant_id: chatCards.tenant_id,
      subject_id: chatCards.subject_id,
      payload: chatCards.payload,
    })
    .from(chatCards)
    .where(
      and(
        eq(chatCards.kind, "status"),
        eq(chatCards.state, "open"),
        eq(chatCards.subject_type, p.subject_type),
        sql`${chatCards.payload}->>'relay' = ${p.relay}`,
        sql`coalesce(${chatCards.payload}->>'polled_at', '') < ${p.due}`,
      ),
    )
    .orderBy(sql`${chatCards.payload}->>'polled_at' NULLS FIRST`)
    .limit(p.limit);
}

export async function writeCardPayload(
  exec: Executor,
  p: { tenant_id: string; card_id: string; payload: Record<string, unknown> },
): Promise<void> {
  await exec
    .update(chatCards)
    .set({ payload: p.payload })
    .where(and(eq(chatCards.tenant_id, p.tenant_id), eq(chatCards.id, p.card_id)));
}

export async function latestTurnId(exec: Executor, tenant_id: string, conversation_id: string) {
  const [turn] = await exec
    .select({ id: conversationTurns.id })
    .from(conversationTurns)
    .where(
      and(
        eq(conversationTurns.tenant_id, tenant_id),
        eq(conversationTurns.conversation_id, conversation_id),
      ),
    )
    .orderBy(desc(conversationTurns.created_at))
    .limit(1);
  return turn?.id ?? null;
}

export async function lastTurnError(exec: Executor, tenant_id: string, conversation_id: string) {
  const [row] = await exec
    .select({ error: conversations.last_turn_error })
    .from(conversations)
    .where(and(eq(conversations.tenant_id, tenant_id), eq(conversations.id, conversation_id)))
    .limit(1);
  return row?.error ?? null;
}

export async function elicitationInput(
  exec: Executor,
  tenant_id: string,
  elicitation_id: string,
): Promise<unknown> {
  const [row] = await exec
    .select({ input: conversationElicitations.input })
    .from(conversationElicitations)
    .where(
      and(
        eq(conversationElicitations.tenant_id, tenant_id),
        eq(conversationElicitations.id, elicitation_id),
      ),
    )
    .limit(1);
  return row?.input ?? null;
}
