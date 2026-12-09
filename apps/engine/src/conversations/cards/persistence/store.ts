import { and, asc, eq, isNull, lt, or, type SQL, sql } from "drizzle-orm";

import {
  type ChatCardKind,
  type ChatCardRow,
  type ChatCardState,
  chatCards,
  conversationElicitations,
  type Executor,
} from "../../../db/index.ts";
import { withoutApprovalHandle } from "../../tools/ask-user/commit-intent.ts";
import { type ActRequest, CARD_CLAIM_TTL_MS, type CardSnapshot, cardQuestion } from "../model.ts";

type ElicitationRow = typeof conversationElicitations.$inferSelect;

export interface CardRecord {
  readonly card: ChatCardRow;
  readonly elicitation: ElicitationRow | null;
}

export interface CardView {
  id: string;
  conversation_id: string;
  kind: ChatCardKind;
  state: ChatCardState;
  question: string | null;
  summary: string | null;
  tool_name: string | null;
  tool_call_id: string | null;
  elicitation_id: string | null;
  parent_message_id: string | null;
  input: Record<string, unknown> | null;
  payload: Record<string, unknown>;
  action: string | null;
  answer: unknown;
  reason: string | null;
  superseded_by: string | null;
  acting: boolean;
  expires_at: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function cardSnapshot(r: CardRecord): CardSnapshot {
  return {
    kind: r.card.kind,
    state: r.card.state,
    action: r.card.action,
    answer: r.card.answer,
    acting_since: r.card.acting_since,
    expires_at: r.card.expires_at,
    elicitation_id: r.card.elicitation_id,
    elicitation_status: r.elicitation?.status ?? null,
    elicitation_output: r.elicitation?.output ?? null,
  };
}

export function cardView(r: CardRecord, now: Date = new Date()): CardView {
  const e = r.elicitation;
  const input = e ? record(e.input) : null;
  const acting =
    r.card.state === "open" &&
    r.card.acting_since !== null &&
    now.getTime() - r.card.acting_since.getTime() < CARD_CLAIM_TTL_MS;
  const lapsed =
    r.card.state === "open" &&
    !acting &&
    r.card.expires_at !== null &&
    r.card.expires_at.getTime() <= now.getTime();
  return {
    id: r.card.id,
    conversation_id: r.card.conversation_id,
    kind: r.card.kind,
    state: lapsed ? "expired" : r.card.state,
    question: e ? cardQuestion(input, e.summary) : null,
    summary: e?.summary ?? null,
    tool_name: e?.tool_name ?? null,
    tool_call_id: e?.tool_call_id ?? null,
    elicitation_id: r.card.elicitation_id,
    parent_message_id: e?.parent_message_id ?? null,
    input: input ? withoutApprovalHandle(input) : null,
    payload: r.card.payload,
    action: r.card.action,
    answer: r.card.answer ?? (e?.status === "resolved" ? (e.output ?? null) : null),
    reason: lapsed ? "deadline_passed" : r.card.reason,
    superseded_by: r.card.superseded_by,
    acting,
    expires_at: r.card.expires_at?.toISOString() ?? null,
    resolved_at: r.card.resolved_at?.toISOString() ?? null,
    created_at: r.card.created_at.toISOString(),
    updated_at: r.card.updated_at.toISOString(),
  };
}

export async function adoptPendingElicitations(
  exec: Executor,
  tenant_id: string,
  conversation_id: string,
): Promise<void> {
  await exec.execute(sql`
    INSERT INTO subkit.chat_cards(id, tenant_id, conversation_id, elicitation_id, kind, state, expires_at, created_at, updated_at)
    SELECT e.id, e.tenant_id, e.conversation_id, e.id,
      CASE
        WHEN e.input->>'kind' = 'support_report' THEN 'support'
        WHEN e.tool_name = 'ask_user_choice' THEN 'choice'
        WHEN e.tool_name = 'ask_user_multi' THEN 'multi'
        WHEN e.tool_name = 'ask_user_text' THEN 'text'
        WHEN e.tool_name = 'ask_user_form' THEN 'form'
        ELSE 'confirm'
      END,
      'open', e.expires_at, e.created_at, e.updated_at
    FROM subkit.conversation_elicitations e
    WHERE e.tenant_id = ${tenant_id}
      AND e.conversation_id = ${conversation_id}
      AND e.status = 'pending'
      AND NOT EXISTS (SELECT 1 FROM subkit.chat_cards c WHERE c.elicitation_id = e.id)
    ON CONFLICT DO NOTHING
  `);
}

function joined(exec: Executor, tenant_id: string, scope: SQL | undefined) {
  return exec
    .select({ card: chatCards, elicitation: conversationElicitations })
    .from(chatCards)
    .leftJoin(
      conversationElicitations,
      and(
        eq(conversationElicitations.id, chatCards.elicitation_id),
        eq(conversationElicitations.tenant_id, tenant_id),
      ),
    )
    .where(and(eq(chatCards.tenant_id, tenant_id), scope));
}

export async function listCards(
  exec: Executor,
  tenant_id: string,
  conversation_id: string,
): Promise<CardRecord[]> {
  await adoptPendingElicitations(exec, tenant_id, conversation_id);
  return joined(exec, tenant_id, eq(chatCards.conversation_id, conversation_id)).orderBy(
    asc(chatCards.created_at),
    asc(chatCards.id),
  );
}

export async function loadCard(
  exec: Executor,
  p: { tenant_id: string; conversation_id: string; card_id: string },
): Promise<CardRecord | null> {
  await adoptPendingElicitations(exec, p.tenant_id, p.conversation_id);
  const [row] = await joined(
    exec,
    p.tenant_id,
    and(eq(chatCards.conversation_id, p.conversation_id), eq(chatCards.id, p.card_id)),
  ).limit(1);
  return row ?? null;
}

export async function claimCard(
  exec: Executor,
  p: { tenant_id: string; conversation_id: string; card_id: string; request: ActRequest },
): Promise<boolean> {
  const stale = new Date(Date.now() - CARD_CLAIM_TTL_MS);
  const rows = await exec
    .update(chatCards)
    .set({
      acting_since: new Date(),
      action: p.request.action,
      answer: p.request.output ?? null,
      updated_at: new Date(),
    })
    .where(
      and(
        eq(chatCards.tenant_id, p.tenant_id),
        eq(chatCards.conversation_id, p.conversation_id),
        eq(chatCards.id, p.card_id),
        eq(chatCards.state, "open"),
        or(isNull(chatCards.acting_since), lt(chatCards.acting_since, stale)),
      ),
    )
    .returning({ id: chatCards.id });
  return rows.length > 0;
}

export async function releaseCardClaim(
  exec: Executor,
  p: { tenant_id: string; card_id: string },
): Promise<void> {
  await exec
    .update(chatCards)
    .set({ acting_since: null, action: null, answer: null, updated_at: new Date() })
    .where(
      and(
        eq(chatCards.tenant_id, p.tenant_id),
        eq(chatCards.id, p.card_id),
        eq(chatCards.state, "open"),
      ),
    );
}

export async function closeCard(
  exec: Executor,
  p: {
    tenant_id: string;
    card_id: string;
    to: Exclude<ChatCardState, "open">;
    reason: string;
    resolved_by?: string | null;
    action?: string | null;
    answer?: unknown;
  },
): Promise<boolean> {
  const rows = await exec
    .update(chatCards)
    .set({
      state: p.to,
      reason: p.reason.slice(0, 200),
      resolved_by: p.resolved_by ?? null,
      resolved_at: new Date(),
      acting_since: null,
      ...(p.action !== undefined ? { action: p.action } : {}),
      ...(p.answer !== undefined ? { answer: p.answer } : {}),
      updated_at: new Date(),
    })
    .where(
      and(
        eq(chatCards.tenant_id, p.tenant_id),
        eq(chatCards.id, p.card_id),
        eq(chatCards.state, "open"),
      ),
    )
    .returning({ id: chatCards.id });
  return rows.length > 0;
}

export async function insertCard(
  exec: Executor,
  values: {
    tenant_id: string;
    conversation_id: string;
    kind: ChatCardKind;
    payload: Record<string, unknown>;
    subject_type?: string;
    subject_id?: string;
  },
): Promise<ChatCardRow> {
  const [row] = await exec.insert(chatCards).values(values).returning();
  if (!row) throw new Error("chat_card_insert_failed");
  return row;
}

export async function findCardBySubject(
  exec: Executor,
  p: { tenant_id: string; subject_type: string; subject_id: string },
): Promise<ChatCardRow | null> {
  const [row] = await exec
    .select()
    .from(chatCards)
    .where(
      and(
        eq(chatCards.tenant_id, p.tenant_id),
        eq(chatCards.subject_type, p.subject_type),
        eq(chatCards.subject_id, p.subject_id),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function updateCard(
  exec: Executor,
  p: {
    tenant_id: string;
    card_id: string;
    payload: Record<string, unknown>;
    state?: ChatCardState;
    reason?: string;
  },
): Promise<void> {
  await exec
    .update(chatCards)
    .set({
      payload: p.payload,
      ...(p.state ? { state: p.state } : {}),
      ...(p.state && p.state !== "open" ? { resolved_at: new Date() } : {}),
      ...(p.reason ? { reason: p.reason } : {}),
      updated_at: new Date(),
    })
    .where(and(eq(chatCards.tenant_id, p.tenant_id), eq(chatCards.id, p.card_id)));
}
