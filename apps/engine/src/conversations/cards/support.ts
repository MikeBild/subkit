import { AuditAction, auditAwait } from "../../audit/index.ts";
import type { ResolvedPrincipal } from "../../auth/index.ts";
import type { Db, Executor } from "../../db/index.ts";
import {
  FEEDBACK_MESSAGE_MAX,
  type FeedbackDiagnostics,
  redactFeedbackDiagnostics,
  redactFeedbackText,
  SUPPORT_CATEGORY,
  submitFeedback,
} from "../../feedback/index.ts";
import { appendMessage } from "../persistence/index.ts";
import { type SupportStatus, supportStatusAfter } from "./model.ts";
import { findCardBySubject, insertCard, updateCard } from "./persistence/store.ts";
import { elicitationInput, lastTurnError, latestTurnId } from "./persistence/support-rows.ts";
import { relaySupportRequest } from "./support-relay.ts";

export const SUPPORT_REPORT_KIND = "support_report";
export const SUPPORT_SUBJECT = "intake_item";
export const SUPPORT_REPLY_AUTHOR = "support";

export interface SupportReportArgs {
  readonly problem: string;
  readonly error_code?: string | undefined;
  readonly run_id?: string | undefined;
  readonly workflow_id?: string | undefined;
  readonly agent_id?: string | undefined;
}

export interface SupportReport {
  readonly problem: string;
  readonly context: Readonly<Record<string, string>>;
  readonly diagnostics: FeedbackDiagnostics;
}

export type SupportRefusal = "support_report_missing" | "support_request_unknown";

export class SupportRefusedError extends Error {
  constructor(readonly code: SupportRefusal) {
    super(code);
    this.name = "SupportRefusedError";
  }
}

function present(entries: Record<string, string | null | undefined>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(entries).filter((entry): entry is [string, string] => Boolean(entry[1])),
  );
}

export async function prefillSupportReport(
  exec: Executor,
  scope: { tenant_id: string; conversation_id: string },
  args: SupportReportArgs,
  now: Date = new Date(),
): Promise<SupportReport> {
  const failure = await lastTurnError(exec, scope.tenant_id, scope.conversation_id);
  const errorCode = args.error_code ?? failure?.code ?? null;
  const context = present({
    conversation_id: scope.conversation_id,
    turn_id: await latestTurnId(exec, scope.tenant_id, scope.conversation_id),
    error_code: errorCode,
    run_id: args.run_id,
    workflow_id: args.workflow_id,
    agent_id: args.agent_id,
  });
  const diagnostics = redactFeedbackDiagnostics({
    route: `/chat/${scope.conversation_id}`,
    ...(errorCode
      ? { recent_errors: [{ code: errorCode, at: failure?.at ?? now.toISOString() }] }
      : {}),
  }).value;
  return {
    problem: redactFeedbackText(args.problem, { emails: true }).value.slice(
      0,
      FEEDBACK_MESSAGE_MAX,
    ),
    context,
    diagnostics,
  };
}

function reportOf(input: unknown): SupportReport | null {
  const report = (input as { report?: unknown } | null)?.report as SupportReport | undefined;
  return report && typeof report.problem === "string" ? report : null;
}

export async function sendSupportCard(
  db: Db,
  p: {
    tenant_id: string;
    conversation_id: string;
    card_id: string;
    principal: ResolvedPrincipal;
    edits?: Readonly<Record<string, unknown>> | undefined;
    now?: Date;
  },
): Promise<Record<string, unknown>> {
  const input = await elicitationInput(db, p.tenant_id, p.card_id);
  const report = reportOf(input);
  if (!report) throw new SupportRefusedError("support_report_missing");
  const edited = typeof p.edits?.problem === "string" ? p.edits.problem.trim() : "";
  const problem = edited || report.problem;
  const sent = await submitFeedback(db, {
    tenant_id: p.tenant_id,
    actor: { kind: p.principal.kind === "user" ? "user" : "system_account", id: p.principal.id },
    report_id: p.card_id,
    kind: "bug",
    category: SUPPORT_CATEGORY,
    message: problem,
    diagnostics: report.diagnostics,
    context: report.context,
    now: p.now ?? new Date(),
  });
  const existing = await findCardBySubject(db, {
    tenant_id: p.tenant_id,
    subject_type: SUPPORT_SUBJECT,
    subject_id: sent.intake_item_id,
  });
  const relayed = existing
    ? null
    : await relaySupportRequest(db, {
        tenant_id: p.tenant_id,
        conversation_id: p.conversation_id,
        card_id: p.card_id,
        principal: p.principal,
        problem,
        report,
        now: p.now ?? new Date(),
      });
  const status =
    existing ??
    (await insertCard(db, {
      tenant_id: p.tenant_id,
      conversation_id: p.conversation_id,
      kind: "status",
      payload: {
        support_status: "sent",
        problem,
        report_id: sent.id,
        intake_item_id: sent.intake_item_id,
        support_card_id: p.card_id,
        ...relayed,
      },
      subject_type: SUPPORT_SUBJECT,
      subject_id: sent.intake_item_id,
    }));
  return {
    confirmed: true,
    sent: true,
    report_id: sent.id,
    intake_item_id: sent.intake_item_id,
    status_card_id: status.id,
  };
}

function supportStatusOf(payload: Record<string, unknown>): SupportStatus {
  const status = payload.support_status;
  return status === "in_progress" || status === "answered" ? status : "sent";
}

export async function replyToSupportRequest(
  db: Db,
  p: {
    tenant_id: string;
    intake_item_id: string;
    status: SupportStatus;
    message?: string | undefined;
    principal: ResolvedPrincipal;
    payload?: Readonly<Record<string, unknown>> | undefined;
  },
): Promise<{ card_id: string; conversation_id: string; message_id: string | null }> {
  const card = await findCardBySubject(db, {
    tenant_id: p.tenant_id,
    subject_type: SUPPORT_SUBJECT,
    subject_id: p.intake_item_id,
  });
  if (!card) throw new SupportRefusedError("support_request_unknown");
  const next = supportStatusAfter(supportStatusOf(card.payload), p.status);
  return db.transaction(async (tx) => {
    const message_id = p.message
      ? await appendMessage(tx, p.tenant_id, card.conversation_id, "assistant", {
          text: p.message,
          author: SUPPORT_REPLY_AUTHOR,
          support: { intake_item_id: p.intake_item_id, status_card_id: card.id },
        })
      : null;
    await updateCard(tx, {
      tenant_id: p.tenant_id,
      card_id: card.id,
      payload: {
        ...card.payload,
        ...p.payload,
        support_status: next,
        ...(message_id ? { reply_message_id: message_id } : {}),
      },
      ...(next === "answered" ? { state: "fulfilled" as const, reason: "support_answered" } : {}),
    });
    await auditAwait(
      {
        tenant_id: p.tenant_id,
        actor_type: p.principal.kind,
        actor_id: p.principal.id,
        action: AuditAction.SUPPORT_REPLIED,
        resource_type: "intake_item",
        resource_id: p.intake_item_id,
        result: "success",
        metadata: {
          conversation_id: card.conversation_id,
          status_card_id: card.id,
          status: next,
          message: message_id !== null,
        },
      },
      tx,
    );
    return { card_id: card.id, conversation_id: card.conversation_id, message_id };
  });
}
