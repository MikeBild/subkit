import { randomUUID } from "node:crypto";
import { localConfirmationOf } from "@shared/device/confirmation.ts";
import { handoverCardOf } from "@shared/device/handover-card.ts";
import { titledFormInput } from "@shared/i18n/field-titles.ts";
import { and, desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import type { PgUpdateSetSource } from "drizzle-orm/pg-core";
import { auditAwait } from "../audit/audit.ts";
import { resolveActor } from "../audit/recorders/types.ts";
import { AuditAction, type AuditActionValue } from "../audit/types.ts";
import {
  assertInsertRow,
  conversationElicitations,
  conversations,
  conversationToolCalls,
  type Db,
  type Executor,
  taskRuns,
} from "../db/index.ts";
import { LocalConfirmationForbiddenError } from "../devices/confirmation-errors.ts";
import { grantsConfirmation, NOTHING_CHANGED } from "../devices/core/local-confirmation.ts";
import { workspaceLanguage } from "../identity/index.ts";
import { logger } from "../logging/index.ts";
import { APPROVAL_TTL_MS, openApprovalCoversRequest } from "../tools/approval.ts";
import { type CONVERSATION_ABANDONED, canOpenElicitation } from "./core/conversation-status.ts";
import { type ElicitationStatus, elicitationSources } from "./core/elicitation-status.ts";
import { type DecidedBy, decidedByAuditActor } from "./decided-by.ts";
import {
  elicitationDecidedAction,
  elicitationRequestedAction,
  elicitationRequestMetadata,
} from "./elicitation-log.ts";
import { transitionConversation } from "./persistence/conversation-status.ts";
import { consumeFinalRunLink } from "./persistence/final-run-link-store.ts";
import { settleHandover } from "./persistence/handover.ts";
import { pickedChoiceLabel } from "./picked-option.ts";
import { applyPlaybookDecision } from "./playbook.ts";
import { humanConfirmationContextFingerprint } from "./playbook-evidence.ts";
import { approvalHandleOf, asksForSameApproval } from "./same-approval.ts";
import {
  approvalHandleFromElicitationInput,
  isWorkflowInputForm,
} from "./tools/ask-user/commit-intent.ts";
import { interpretConfirmDecision } from "./tools/ask-user/interpret-confirm.ts";
import { redactElicitationOutput } from "./tools/ask-user/redact-answer.ts";

export type { ElicitationStatus };

interface ElicitationTransition {
  tenant_id: string;
  ids: readonly string[];
  to: ElicitationStatus;
  set: Omit<PgUpdateSetSource<typeof conversationElicitations>, "status" | "id" | "tenant_id">;
}

async function transitionElicitations(exec: Executor, transition: ElicitationTransition) {
  const sources = elicitationSources(transition.to);
  if (sources.length === 0 || transition.ids.length === 0) return [];
  return exec
    .update(conversationElicitations)
    .set({ ...transition.set, status: transition.to })
    .where(
      and(
        eq(conversationElicitations.tenant_id, transition.tenant_id),
        inArray(conversationElicitations.id, [...transition.ids]),
        inArray(conversationElicitations.status, sources),
      ),
    )
    .returning();
}

function attachedToolCalls(row: {
  id: string;
  tenant_id: string;
  conversation_id: string;
  tool_call_id: string | null;
}) {
  return and(
    eq(conversationToolCalls.tenant_id, row.tenant_id),
    eq(conversationToolCalls.conversation_id, row.conversation_id),
    or(
      row.tool_call_id ? eq(conversationToolCalls.id, row.tool_call_id) : undefined,
      sql`${conversationToolCalls.output} ->> 'elicitation_id' = ${row.id}`,
    ),
  );
}

export interface ElicitationRecord {
  id: string;
  conversation_id: string;
  tool_call_id: string | null;
  tool_name: string;
  summary: string;
  input: unknown;
  output: unknown;
  status: ElicitationStatus;
  decision_reason: string | null;
  delivery_last_error: string | null;
  delivery_attempts: number;
  created_at: string;
  parent_message_id?: string | null;
}

interface NativeDeliveryClaim {
  elicitation: ElicitationRecord;
  lease_id: string;
}

export async function claimNativeElicitationDelivery(
  p: { tenant_id: string; conversation_id: string; id: string; lease_ms?: number },
  exec: Executor,
): Promise<NativeDeliveryClaim | null> {
  const lease_id = randomUUID();
  const now = new Date();
  const lease_expires_at = new Date(now.getTime() + (p.lease_ms ?? 90_000));
  const [row] = await exec
    .update(conversationElicitations)
    .set({
      protocol_native: true,
      delivery_lease_id: lease_id,
      delivery_lease_expires_at: lease_expires_at,
      delivery_last_error: null,
      delivery_attempts: sql`${conversationElicitations.delivery_attempts} + 1`,
      updated_at: now,
    })
    .where(
      and(
        eq(conversationElicitations.tenant_id, p.tenant_id),
        eq(conversationElicitations.conversation_id, p.conversation_id),
        eq(conversationElicitations.id, p.id),
        eq(conversationElicitations.status, "pending"),
        or(
          isNull(conversationElicitations.delivery_lease_expires_at),
          lt(conversationElicitations.delivery_lease_expires_at, now),
        ),
      ),
    )
    .returning();
  return row ? { elicitation: rowToRecord(row), lease_id } : null;
}

export async function releaseNativeElicitationDelivery(
  p: { tenant_id: string; id: string; lease_id: string; error_code?: string },
  exec: Executor,
): Promise<void> {
  await exec
    .update(conversationElicitations)
    .set({
      delivery_lease_id: null,
      delivery_lease_expires_at: null,
      delivery_last_error: p.error_code ?? null,
      updated_at: new Date(),
    })
    .where(
      and(
        eq(conversationElicitations.tenant_id, p.tenant_id),
        eq(conversationElicitations.id, p.id),
        eq(conversationElicitations.delivery_lease_id, p.lease_id),
        eq(conversationElicitations.status, "pending"),
      ),
    );
}

export async function acknowledgeNativeUrlElicitation(
  p: { tenant_id: string; id: string; lease_id: string },
  exec: Executor,
): Promise<void> {
  await exec
    .update(conversationElicitations)
    .set({
      delivery_lease_id: null,
      delivery_lease_expires_at: null,
      delivery_last_error: sql`case
        when ${conversationElicitations.delivery_last_error} in ('url_completed', 'url_failed')
          then ${conversationElicitations.delivery_last_error}
        else 'url_accepted'
      end`,
      updated_at: new Date(),
    })
    .where(
      and(
        eq(conversationElicitations.tenant_id, p.tenant_id),
        eq(conversationElicitations.id, p.id),
        eq(conversationElicitations.delivery_lease_id, p.lease_id),
        eq(conversationElicitations.status, "pending"),
      ),
    );
}

type Row = typeof conversationElicitations.$inferSelect;

function rowToRecord(row: Row): ElicitationRecord {
  return {
    id: row.id,
    conversation_id: row.conversation_id,
    tool_call_id: row.tool_call_id,
    tool_name: row.tool_name,
    summary: row.summary,
    input: row.input,
    output: row.output,
    status: row.status as ElicitationStatus,
    decision_reason: row.decision_reason,
    delivery_last_error: row.delivery_last_error,
    delivery_attempts: row.delivery_attempts,
    created_at: row.created_at.toISOString(),
    parent_message_id: row.parent_message_id,
  };
}

interface CreateElicitationParams {
  tenant_id: string;
  conversation_id: string;
  tool_call_id: string | null;
  parent_message_id?: string | null;
  tool_name: string;
  summary: string;
  input: unknown;
  actor_id: string | null;
  actor_type?: import("../audit/types.ts").AuditActorType;
  expires_at?: Date;
  reuse_open_approval?: boolean;
}

export const ELICITATION_HUMAN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function elicitationExpiry(input: unknown, now: Date): Date {
  if (approvalHandleFromElicitationInput(input)) {
    return new Date(now.getTime() + APPROVAL_TTL_MS);
  }
  const embedded =
    input && typeof input === "object" && !Array.isArray(input)
      ? (input as { expires_at?: unknown }).expires_at
      : undefined;
  if (typeof embedded === "string") {
    const parsed = Date.parse(embedded);
    if (Number.isFinite(parsed)) return new Date(parsed);
  }
  return new Date(now.getTime() + ELICITATION_HUMAN_TTL_MS);
}

export type ElicitationOpening =
  | { ok: true; elicitation: ElicitationRecord }
  | { ok: false; reason: typeof CONVERSATION_ABANDONED };

export function createElicitation(
  p: CreateElicitationParams,
  exec: Executor,
): Promise<ElicitationOpening> {
  return openElicitation(p, false, exec);
}

export function createNativeElicitation(
  p: CreateElicitationParams,
  exec: Executor,
): Promise<ElicitationOpening> {
  return openElicitation(p, true, exec);
}

const OPEN_TASK_RUN_STATES = ["running", "waiting", "sleeping"] as const;

async function holdTaskRunOfConversation(
  p: CreateElicitationParams,
  reason: typeof CONVERSATION_ABANDONED,
  exec: Executor,
): Promise<void> {
  const [run] = await exec
    .select({ id: taskRuns.id })
    .from(taskRuns)
    .where(
      and(
        eq(taskRuns.tenant_id, p.tenant_id),
        eq(taskRuns.conversation_id, p.conversation_id),
        inArray(taskRuns.state, [...OPEN_TASK_RUN_STATES]),
      ),
    )
    .limit(1);
  if (!run) return;
  const { observeTaskRun } = await import("../tasks/run-driver.ts");
  await observeTaskRun(exec as Db, {
    tenant_id: p.tenant_id,
    task_run_id: run.id,
    turn: {
      id: null,
      driver: "task",
      failure: { code: reason, retry_at: null },
      interrupted: false,
    },
    source: "chat",
  });
}

async function openElicitation(
  p: CreateElicitationParams,
  protocolNative: boolean,
  exec: Executor,
): Promise<ElicitationOpening> {
  const [conversation] = await exec
    .select({ status: conversations.status })
    .from(conversations)
    .where(and(eq(conversations.tenant_id, p.tenant_id), eq(conversations.id, p.conversation_id)))
    .limit(1)
    .for("update");
  const admission = conversation ? canOpenElicitation(conversation.status) : { ok: true as const };
  if (admission.ok) {
    const titled =
      p.tool_name === "ask_user_form"
        ? { ...p, input: titledFormInput(p.input, await workspaceLanguage(p.tenant_id, exec)) }
        : p;
    return { ok: true, elicitation: await insertElicitation(titled, protocolNative, exec) };
  }
  logger.info({
    module: "conversation",
    action: "elicitation.refused",
    msg: "refused a question on an abandoned conversation; no elicitation was opened",
    tenant_id: p.tenant_id,
    conversation_id: p.conversation_id,
    tool_name: p.tool_name,
    reason: admission.reason,
    ...(p.tool_call_id ? { tool_call_id: p.tool_call_id } : {}),
  });
  await holdTaskRunOfConversation(p, admission.reason, exec);
  return admission;
}

const markAwaitingInput = (exec: Executor, p: CreateElicitationParams) =>
  transitionConversation(exec, {
    tenant_id: p.tenant_id,
    conversation_id: p.conversation_id,
    to: "awaiting_input",
    set: { updated_at: new Date() },
  });

async function findReusableApproval(
  exec: Executor,
  p: CreateElicitationParams,
  pending: readonly Row[],
  protocolNative: boolean,
): Promise<Row | undefined> {
  if (protocolNative) return undefined;
  const lookupAt = new Date();
  const request = { tool_name: p.tool_name, input: p.input };
  const requestedHandle = approvalHandleOf(p.input);
  for (const row of pending) {
    if (!asksForSameApproval(row, request, lookupAt)) continue;
    const openHandle = approvalHandleOf(row.input);
    if (openHandle === null) return row;
    if (
      requestedHandle !== null &&
      (await openApprovalCoversRequest(exec, p.tenant_id, openHandle, requestedHandle))
    )
      return row;
  }
  return undefined;
}

async function insertElicitation(
  p: CreateElicitationParams,
  protocolNative: boolean,
  exec: Executor,
): Promise<ElicitationRecord> {
  const input =
    p.input && typeof p.input === "object" && !Array.isArray(p.input)
      ? (p.input as Record<string, unknown>)
      : {};
  let playbookContextFingerprint: string | null = null;
  if (p.tool_name === "ask_user_confirm" && !input.commit_intent) {
    const [conversation] = await exec
      .select({ draft: conversations.draft, playbook: conversations.playbook })
      .from(conversations)
      .where(and(eq(conversations.tenant_id, p.tenant_id), eq(conversations.id, p.conversation_id)))
      .limit(1);
    playbookContextFingerprint = humanConfirmationContextFingerprint(
      conversation?.playbook,
      input.question,
      conversation?.draft,
    );
  }
  const stale = await exec
    .select()
    .from(conversationElicitations)
    .where(
      and(
        eq(conversationElicitations.tenant_id, p.tenant_id),
        eq(conversationElicitations.conversation_id, p.conversation_id),
        eq(conversationElicitations.status, "pending"),
      ),
    );
  const openApproval = p.reuse_open_approval
    ? await findReusableApproval(exec, p, stale, protocolNative)
    : undefined;
  if (openApproval) {
    await markAwaitingInput(exec, p);
    logger.info({
      module: "conversation",
      action: "elicitation.reused_open_approval",
      msg: "open approval for the same draft save kept; no new elicitation created",
      tenant_id: p.tenant_id,
      conversation_id: p.conversation_id,
      elicitation_id: openApproval.id,
      tool_name: p.tool_name,
      kept_approval_handle: approvalHandleOf(openApproval.input) !== null,
      ...(p.tool_call_id ? { tool_call_id: p.tool_call_id } : {}),
    });
    return rowToRecord(openApproval);
  }
  if (stale.length > 0) {
    const staleIds = stale.map((row) => row.id);
    await transitionElicitations(exec, {
      tenant_id: p.tenant_id,
      ids: staleIds,
      to: "cancelled",
      set: {
        decision_reason: "superseded_by_new_elicitation",
        decided_at: new Date(),
        updated_at: new Date(),
      },
    });
    await exec
      .update(conversationToolCalls)
      .set({
        output: {
          ok: false,
          abandoned: true,
          reason: "elicitation_superseded",
        } as Record<string, unknown>,
      })
      .where(or(...stale.map(attachedToolCalls)));
    for (const row of stale)
      await settleHandover(exec, { ...row, status: "timeout", reason: null });
  }
  const [inserted] = await exec
    .insert(conversationElicitations)
    .values({
      tenant_id: p.tenant_id,
      conversation_id: p.conversation_id,
      tool_call_id: p.tool_call_id,
      ...(p.parent_message_id ? { parent_message_id: p.parent_message_id } : {}),
      tool_name: p.tool_name,
      summary: p.summary,
      input: (p.input ?? {}) as Record<string, unknown>,
      status: "pending",
      protocol_native: protocolNative,
      playbook_context_fingerprint: playbookContextFingerprint,
      expires_at: p.expires_at ?? elicitationExpiry(p.input, new Date()),
    })
    .returning();
  assertInsertRow(inserted, "elicitation");
  await markAwaitingInput(exec, p);
  const inputKind =
    p.input && typeof p.input === "object" && p.input !== null
      ? ((p.input as { kind?: unknown }).kind ?? null)
      : null;
  const intentKind =
    p.input && typeof p.input === "object" && p.input !== null
      ? (((p.input as { commit_intent?: { kind?: unknown } }).commit_intent?.kind ?? null) as
          | string
          | null)
      : null;
  logger.info({
    module: "conversation",
    action: "elicitation.created",
    msg: "elicitation persisted; conversation transitioned to awaiting_input",
    tenant_id: p.tenant_id,
    conversation_id: p.conversation_id,
    elicitation_id: inserted.id,
    tool_name: p.tool_name,
    ...(p.tool_call_id ? { tool_call_id: p.tool_call_id } : {}),
    ...(typeof inputKind === "string" ? { input_kind: inputKind } : {}),
    ...(typeof intentKind === "string" ? { commit_intent_kind: intentKind } : {}),
  });
  await auditAwait(
    {
      tenant_id: p.tenant_id,
      ...resolveActor({
        tenant_id: p.tenant_id,
        actor_id: p.actor_id,
        actor_type: p.actor_type ?? (p.actor_id === null ? "system" : "unknown"),
      }),
      action: requestAuditAction(p.tool_name, p.input),
      ...(isWorkflowInputForm(p.tool_name, p.input) ? { reason: "workflow_input_requested" } : {}),
      resource_type: "conversation_elicitation",
      resource_id: inserted.id,
      result: "success",
      metadata: elicitationRequestMetadata(p),
    },
    exec,
  );
  return rowToRecord(inserted);
}

export async function demoteElicitationToPortal(
  tenant_id: string,
  id: string,
  exec: Executor,
): Promise<void> {
  const [demoted] = await exec
    .update(conversationElicitations)
    .set({ protocol_native: false, updated_at: new Date() })
    .where(
      and(
        eq(conversationElicitations.tenant_id, tenant_id),
        eq(conversationElicitations.id, id),
        eq(conversationElicitations.status, "pending"),
      ),
    )
    .returning();
  if (!demoted) return;
  await auditAwait(
    {
      tenant_id,
      actor_type: "system",
      actor_id: null,
      action: AuditAction.ELICITATION_DEMOTED_TO_PORTAL,
      resource_type: "conversation_elicitation",
      resource_id: demoted.id,
      result: "success",
      metadata: {
        conversation_id: demoted.conversation_id,
        tool_name: demoted.tool_name,
      },
    },
    exec,
  );
}

export async function getElicitation(
  tenant_id: string,
  id: string,
  exec: Executor,
): Promise<ElicitationRecord | null> {
  const rows = await exec
    .select()
    .from(conversationElicitations)
    .where(
      and(eq(conversationElicitations.tenant_id, tenant_id), eq(conversationElicitations.id, id)),
    )
    .limit(1);
  const row = rows[0];
  return row ? rowToRecord(row) : null;
}

export async function getPendingElicitationByToolCall(
  tenant_id: string,
  conversation_id: string,
  tool_call_id: string,
  exec: Executor,
): Promise<ElicitationRecord | null> {
  const rows = await exec
    .select()
    .from(conversationElicitations)
    .where(
      and(
        eq(conversationElicitations.tenant_id, tenant_id),
        eq(conversationElicitations.conversation_id, conversation_id),
        eq(conversationElicitations.tool_call_id, tool_call_id),
      ),
    )
    .orderBy(desc(conversationElicitations.created_at));
  if (rows.length === 0) return null;
  const pending = rows.find((r) => r.status === "pending");
  const row = pending ?? rows[0];
  return row ? rowToRecord(row) : null;
}

export async function listElicitationsForConversation(
  tenant_id: string,
  conversation_id: string,
  exec: Executor,
): Promise<ElicitationRecord[]> {
  const rows = await exec
    .select()
    .from(conversationElicitations)
    .where(
      and(
        eq(conversationElicitations.tenant_id, tenant_id),
        eq(conversationElicitations.conversation_id, conversation_id),
      ),
    )
    .orderBy(desc(conversationElicitations.created_at));
  return rows.map(rowToRecord);
}

export async function setElicitationParentMessage(
  exec: Executor,
  ids: string[],
  parent_message_id: string,
): Promise<void> {
  if (ids.length === 0) return;
  await exec
    .update(conversationElicitations)
    .set({ parent_message_id })
    .where(inArray(conversationElicitations.id, ids));
}

type StageElicitationAnswerResult =
  | { kind: "not_found" }
  | { kind: "already_resolved"; existing: ElicitationRecord }
  | { kind: "staged" };

export async function stageElicitationAnswer(
  p: { tenant_id: string; conversation_id: string; id: string; output: unknown },
  exec: Executor,
): Promise<StageElicitationAnswerResult> {
  const [row] = await exec
    .update(conversationElicitations)
    .set({ output: (p.output ?? null) as Record<string, unknown> | null, updated_at: new Date() })
    .where(
      and(
        eq(conversationElicitations.tenant_id, p.tenant_id),
        eq(conversationElicitations.conversation_id, p.conversation_id),
        eq(conversationElicitations.id, p.id),
        eq(conversationElicitations.status, "pending"),
      ),
    )
    .returning();
  if (row) return { kind: "staged" };
  const existing = await getElicitation(p.tenant_id, p.id, exec);
  if (!existing || existing.conversation_id !== p.conversation_id) return { kind: "not_found" };
  return { kind: "already_resolved", existing };
}

type ResolveElicitationResult =
  | { kind: "not_found" }
  | { kind: "already_resolved"; existing: ElicitationRecord }
  | { kind: "resolved"; record: ElicitationRecord };

type ElicitationTransportOutcome = "succeeded" | "failed";

type ElicitationSurface = "mcp_elicitation" | "portal";

interface ElicitationResolveAuditMetadata {
  conversation_id: string;
  tool_name: string;
  surface: ElicitationSurface;
  elicitation_transport?: ElicitationTransportOutcome;
  [k: string]: unknown;
}

interface ResolveElicitationInput {
  tenant_id: string;
  id: string;
  output: unknown;
  decided_by: DecidedBy | null;
  reason?: string;
  status?: "resolved" | "cancelled" | "timeout";
  transport?: ElicitationTransportOutcome;
  local_confirmation_checked?: boolean;
}

export async function resolveElicitation(
  p: ResolveElicitationInput,
  exec: Executor,
): Promise<ResolveElicitationResult> {
  return exec.transaction((tx) => resolveElicitationWithin(p, tx));
}

export async function cancelPendingElicitations(
  exec: Executor,
  p: { tenant_id: string; conversation_id: string; decided_by: DecidedBy | null },
): Promise<number> {
  const pending = await exec
    .select({ id: conversationElicitations.id })
    .from(conversationElicitations)
    .where(
      and(
        eq(conversationElicitations.tenant_id, p.tenant_id),
        eq(conversationElicitations.conversation_id, p.conversation_id),
        eq(conversationElicitations.status, "pending"),
      ),
    );
  let cancelled = 0;
  for (const row of pending) {
    const result = await resolveElicitation(
      {
        tenant_id: p.tenant_id,
        id: row.id,
        output: null,
        decided_by: p.decided_by,
        status: "cancelled",
        reason: "conversation_stopped",
      },
      exec,
    );
    if (result.kind === "resolved") cancelled += 1;
  }
  return cancelled;
}

function requestAuditAction(tool_name: string, input: unknown): AuditActionValue {
  if (isWorkflowInputForm(tool_name, input)) return AuditAction.CONVERSATION_UPDATED;
  return elicitationRequestedAction(tool_name);
}

function resolveAuditAction(
  status: ElicitationStatus,
  tool_name: string,
  input: unknown,
  output: unknown,
): AuditActionValue {
  if (status !== "timeout" && isWorkflowInputForm(tool_name, input))
    return AuditAction.CONVERSATION_UPDATED;
  return elicitationDecidedAction(status, tool_name, output);
}

async function resolveElicitationWithin(
  p: ResolveElicitationInput,
  exec: Executor,
): Promise<ResolveElicitationResult> {
  const status: ElicitationStatus = p.status ?? "resolved";
  const [pendingRow] = await exec
    .select({
      tool_name: conversationElicitations.tool_name,
      input: conversationElicitations.input,
      conversation_id: conversationElicitations.conversation_id,
      playbook_context_fingerprint: conversationElicitations.playbook_context_fingerprint,
    })
    .from(conversationElicitations)
    .where(
      and(
        eq(conversationElicitations.tenant_id, p.tenant_id),
        eq(conversationElicitations.id, p.id),
      ),
    )
    .limit(1);
  if (
    !p.local_confirmation_checked &&
    localConfirmationOf(pendingRow?.input) !== null &&
    grantsConfirmation(p.status ?? "resolved", interpretConfirmDecision(p.output))
  ) {
    throw new LocalConfirmationForbiddenError("unchecked");
  }
  const persistedOutput = pendingRow
    ? redactElicitationOutput(pendingRow.tool_name, pendingRow.input, p.output ?? null)
    : (p.output ?? null);
  let playbookContextFingerprint: string | null = null;
  if (
    status === "resolved" &&
    pendingRow?.tool_name === "ask_user_confirm" &&
    p.decided_by?.kind === "user" &&
    interpretConfirmDecision(p.output) === "confirmed"
  ) {
    const input =
      pendingRow.input && typeof pendingRow.input === "object" && !Array.isArray(pendingRow.input)
        ? (pendingRow.input as Record<string, unknown>)
        : {};
    if (!input.commit_intent) {
      const [conversation] = await exec
        .select({ draft: conversations.draft, playbook: conversations.playbook })
        .from(conversations)
        .where(
          and(
            eq(conversations.tenant_id, p.tenant_id),
            eq(conversations.id, pendingRow.conversation_id),
          ),
        )
        .limit(1);
      const currentContextFingerprint = humanConfirmationContextFingerprint(
        conversation?.playbook,
        input.question,
        conversation?.draft,
      );
      playbookContextFingerprint =
        pendingRow.playbook_context_fingerprint !== null &&
        pendingRow.playbook_context_fingerprint === currentContextFingerprint
          ? pendingRow.playbook_context_fingerprint
          : null;
    }
  }
  const [row] = await transitionElicitations(exec, {
    tenant_id: p.tenant_id,
    ids: [p.id],
    to: status,
    set: {
      output: persistedOutput as Record<string, unknown> | null,
      decided_by: p.decided_by?.id ?? null,
      decided_by_kind: p.decided_by?.kind ?? null,
      decided_at: new Date(),
      playbook_context_fingerprint: playbookContextFingerprint,
      decision_reason: p.reason ?? null,
      updated_at: new Date(),
    },
  });
  if (!row) {
    const [existing] = await exec
      .select()
      .from(conversationElicitations)
      .where(
        and(
          eq(conversationElicitations.tenant_id, p.tenant_id),
          eq(conversationElicitations.id, p.id),
        ),
      )
      .limit(1);
    if (!existing) return { kind: "not_found" };
    return { kind: "already_resolved", existing: rowToRecord(existing) };
  }
  await consumeFinalRunLink(exec, p.tenant_id, row.input);
  if (
    row.tool_name === "ask_user_confirm" ||
    row.tool_name === "ask_user_choice" ||
    row.tool_name === "ask_user_multi"
  ) {
    const accepted =
      status === "resolved" &&
      (row.tool_name !== "ask_user_confirm" || interpretConfirmDecision(p.output) === "confirmed");
    await exec
      .update(conversationToolCalls)
      .set({ outcome: accepted ? "ok" : "denied" })
      .where(and(attachedToolCalls(row), eq(conversationToolCalls.outcome, "pending")));
  }
  await settleHandover(exec, { ...row, output: p.output, reason: p.reason ?? null });
  if (
    row.tool_name === "ask_user_choice" &&
    status === "resolved" &&
    handoverCardOf(row.input) === null
  ) {
    const input =
      row.input && typeof row.input === "object" && !Array.isArray(row.input)
        ? (row.input as { question?: unknown; playbook_step_id?: unknown })
        : {};
    const answerLabel = pickedChoiceLabel(row.input, p.output);
    if (answerLabel && typeof input.question === "string") {
      const revision = await applyPlaybookDecision(
        exec,
        {
          tenant_id: p.tenant_id,
          conversation_id: row.conversation_id,
          actor: decidedByAuditActor(p.decided_by),
          request_source: row.protocol_native ? "mcp" : "ui",
        },
        {
          elicitation_id: row.id,
          step_id: typeof input.playbook_step_id === "string" ? input.playbook_step_id : null,
          question: input.question,
          answer_label: answerLabel,
        },
      );
      if (revision !== null) {
        logger.info({
          module: "conversation",
          action: "playbook.decision_applied",
          msg: "answered choice recorded on its playbook step",
          tenant_id: p.tenant_id,
          conversation_id: row.conversation_id,
          elicitation_id: row.id,
          revision,
        });
      }
    }
  }
  const metadata: ElicitationResolveAuditMetadata = {
    conversation_id: row.conversation_id,
    tool_name: row.tool_name,
    surface: row.protocol_native ? "mcp_elicitation" : "portal",
    ...(status === "timeout" ? { outcome: "expired" } : {}),
    ...(p.transport && row.protocol_native ? { elicitation_transport: p.transport } : {}),
  };
  await auditAwait(
    {
      tenant_id: p.tenant_id,
      ...decidedByAuditActor(p.decided_by),
      action: resolveAuditAction(status, row.tool_name, row.input, p.output),
      resource_type: "conversation_elicitation",
      resource_id: row.id,
      result: "success",
      reason:
        p.reason ??
        (isWorkflowInputForm(row.tool_name, row.input) ? `workflow_input_${status}` : null),
      metadata,
    },
    exec,
  );
  return { kind: "resolved", record: rowToRecord(row) };
}

export async function resolveElicitationAndReactivate(
  p: {
    tenant_id: string;
    conversation_id: string;
    id: string;
    output: unknown;
    decided_by: DecidedBy | null;
    reason?: string;
    status?: "resolved" | "cancelled";
    transport?: ElicitationTransportOutcome;
  },
  db: Db,
): Promise<ResolveElicitationResult> {
  let resolution!: ResolveElicitationResult;
  await db.transaction(async (tx) => {
    resolution = await resolveElicitation(
      {
        tenant_id: p.tenant_id,
        id: p.id,
        output: p.output,
        decided_by: p.decided_by,
        ...(p.reason ? { reason: p.reason } : {}),
        ...(p.status ? { status: p.status } : {}),
        ...(p.transport ? { transport: p.transport } : {}),
      },
      tx,
    );
    if (resolution.kind === "resolved") {
      await transitionConversation(tx, {
        tenant_id: p.tenant_id,
        conversation_id: p.conversation_id,
        to: "active",
        set: { updated_at: new Date() },
      });
    }
  });
  return resolution;
}

export type ElicitationExpiryReason =
  | "approval_expired"
  | "approval_abandoned"
  | "credential_setup_expired"
  | "handover_expired"
  | "handover_time_limit"
  | "local_confirmation_expired"
  | "prompt_expired";

const EXPIRY_NOTES: Readonly<Record<ElicitationExpiryReason, string>> = {
  approval_expired:
    "the operator did not answer the confirmation within the approval window; nothing ran. Ask the user whether they still want this action, and re-issue the tool call if so.",
  approval_abandoned:
    "the operator DID approve this, but the approval could not be carried out before it expired, so nothing ran. Tell the user their approval was received and arrived too late to execute, and re-issue the tool call if they still want it.",
  credential_setup_expired:
    "the secure credential setup link expired before the operator submitted it; no credential was stored. Ask whether they want a fresh credential prompt and re-issue the tool call if so.",
  handover_expired:
    "the person did not come back to this step for seven days, so it was closed. Nobody stopped the task. Say what is still open; hand over again only if they ask for it.",
  handover_time_limit:
    "the time limit of this task run was reached while it waited for the person. Nobody stopped it. Finish now: say what is done, what is still open, and that the time limit of the run ended the wait.",
  local_confirmation_expired: `nobody confirmed this local step before its deadline. ${NOTHING_CHANGED.en} Choose another way or finish with a written result; ask again only if the person still wants it.`,
  prompt_expired:
    "the question went unanswered long enough to expire; nothing ran. Ask it again if the answer is still needed.",
};

export function expiredToolCallUpdate(reason: ElicitationExpiryReason): {
  output: Record<string, unknown>;
  outcome: "expired";
  confirmation_state: "expired";
} {
  return {
    output: {
      ok: false,
      abandoned: true,
      outcome: "expired",
      reason,
      note: EXPIRY_NOTES[reason],
      ...(reason === "local_confirmation_expired" ? { message: NOTHING_CHANGED } : {}),
    },
    outcome: "expired",
    confirmation_state: "expired",
  };
}

export async function expireElicitationAndReactivate(
  p: {
    tenant_id: string;
    conversation_id: string;
    id: string;
    reason?: ElicitationExpiryReason;
  },
  db: Db,
): Promise<ResolveElicitationResult> {
  const reason = p.reason ?? "approval_expired";
  let resolution!: ResolveElicitationResult;
  await db.transaction(async (tx) => {
    resolution = await resolveElicitation(
      {
        tenant_id: p.tenant_id,
        id: p.id,
        output: null,
        decided_by: null,
        reason,
        status: "timeout",
      },
      tx,
    );
    if (resolution.kind !== "resolved") return;
    await transitionConversation(tx, {
      tenant_id: p.tenant_id,
      conversation_id: p.conversation_id,
      to: "active",
      from: ["awaiting_input"],
      set: { updated_at: new Date() },
    });
    await tx
      .update(conversationToolCalls)
      .set(expiredToolCallUpdate(reason))
      .where(attachedToolCalls({ ...resolution.record, tenant_id: p.tenant_id }));
  });
  return resolution;
}
