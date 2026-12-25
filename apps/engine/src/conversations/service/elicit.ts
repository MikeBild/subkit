import { type LocalConfirmation, localConfirmationOf } from "@shared/device/confirmation.ts";
import { handoverCardOf } from "@shared/device/handover-card.ts";
import { finalRunLinkUrl } from "@shared/final-run-link.ts";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { auditAwait } from "../../audit/audit.ts";
import { AuditAction } from "../../audit/types.ts";
import type { ResolvedPrincipal } from "../../auth/types.ts";
import type { Db } from "../../db/client.ts";
import { conversationToolCalls, users, workflowReviewReceipts } from "../../db/schema/index.ts";
import {
  type LocalConfirmationPort,
  NO_LOCAL_CONFIRMATION_PORT,
} from "../../devices/confirmation-port.ts";
import { askBeforeWritingFor } from "../../identity/index.ts";
import { isBusinessDecisionTool } from "../../llm/index.ts";
import { withContext } from "../../logging/context.ts";
import { rehydrateApprovalRequester } from "../../tools/approval-requester.ts";
import type { AnswerActor } from "../answer-actor.ts";
import { decidedByAuditActor, decidedByFor } from "../decided-by.ts";
import type { ElicitationBridge } from "../elicitation-bridge.ts";
import { logElicitationDecided } from "../elicitation-log.ts";
import type { ElicitationRecord } from "../elicitations.ts";
import {
  ElicitationActorMismatchError,
  ElicitationAnswerActorUnavailableError,
  ElicitationNotFoundError,
  ElicitationValidationError,
} from "../errors.ts";
import { confirmPickedFinalRun, finalRunFollowUp, isFinalRunPick } from "../final-run-confirm.ts";
import { checkLocalDecision, recordLocalDecision } from "../local-confirmation.ts";
import { runLoop } from "../loop/index.ts";
import type { ResumedDecision } from "../loop/types.ts";
import { applyElicitationOutcome } from "../persistence/apply-outcome.ts";
import type { AutoPersistDispatch } from "../persistence/auto-persist/index.ts";
import { transitionConversation } from "../persistence/conversation-status.ts";
import { assertHandoverPerson } from "../persistence/handover.ts";
import {
  confirmTransitionState,
  interpretConfirmDecision,
  normalizeConfirmOutput,
} from "../tools/ask-user/interpret-confirm.ts";
import { conversationTurnId, markConversationTurnFailed } from "../turns.ts";
import type { TaskRunMarker, TurnEvent } from "../types.ts";
import { getConversation } from "./get.ts";
import {
  ConversationNotFoundError,
  type ConversationTurnOutcome,
  ElicitationAlreadyResolvedError,
  isAskUserToolName,
} from "./shared.ts";
import {
  assertConversationWriter,
  assertTaskRunApprovalDecider,
  requireTaskRunPrincipal,
  TaskRunApprovalUnavailableError,
} from "./task-run-access.ts";

export interface RespondElicitationParams {
  tenant_id: string;
  conversation_id: string;
  elicitation_id: string;
  actor_id: string | null;
  principal?: ResolvedPrincipal | null;
  write_via?: "chat_thread";
  answer_actor: AnswerActor;
  output: unknown;
  reason?: string;
  resolution_status?: "resolved" | "cancelled";
  require_same_actor?: boolean;
  onEvent?: Parameters<typeof runLoop>[0]["onEvent"];
  turn_abort_ctrl: AbortController;
  elicitationBridge?: ElicitationBridge;
  surface?: Parameters<typeof runLoop>[0]["surface"];
  locale?: "de" | "en";
  local_confirmations?: LocalConfirmationPort;
  boss?: Parameters<typeof finalRunFollowUp>[1];
  now?: Date;
}

export { ConversationNotFoundError } from "./shared.ts";

function mergeFieldErrorsIntoInput(
  tool_name: string,
  input: unknown,
  field_errors: Array<{ name: string; message: string }>,
): unknown {
  if (tool_name !== "ask_user_form" || !input || typeof input !== "object") return input;
  const obj = input as Record<string, unknown>;
  if (!Array.isArray(obj.fields)) return input;
  const byName = new Map(field_errors.map((e) => [e.name, e.message]));
  return {
    ...obj,
    fields: obj.fields.map((f) => {
      if (!f || typeof f !== "object") return f;
      const field = f as Record<string, unknown>;
      const message = typeof field.name === "string" ? byName.get(field.name) : undefined;
      return message ? { ...field, error_message: message } : field;
    }),
  };
}

export async function respondElicitation(
  p: RespondElicitationParams,
  exec: Db,
): Promise<ConversationTurnOutcome> {
  const turn_id = conversationTurnId(p.turn_abort_ctrl);
  const onEvent = p.onEvent;
  const scoped = {
    ...p,
    ...(onEvent
      ? {
          onEvent: (event: import("../types.ts").TurnEvent) =>
            onEvent({ ...event, ...{ conversation_id: p.conversation_id, turn_id } }),
        }
      : {}),
  };
  const outcome = await driveElicitation(scoped, exec).catch((error: unknown) => {
    markConversationTurnFailed(p.turn_abort_ctrl);
    throw error;
  });
  return { ...outcome, ...(turn_id ? { turn_id } : {}) };
}

async function driveElicitation(
  p: RespondElicitationParams,
  exec: Db,
): Promise<ConversationTurnOutcome> {
  const taskRun = await assertConversationWriter(exec, p);
  if (p.require_same_actor) {
    const detail = await getConversation(p.tenant_id, p.conversation_id, exec);
    if (!detail) throw new ConversationNotFoundError(p.conversation_id);
    if (detail.conversation.owner_id !== p.actor_id) {
      throw new ElicitationActorMismatchError(p.conversation_id, p.actor_id);
    }
  }

  const { getElicitation } = await import("../elicitations.ts");
  const pendingRow = await getElicitation(p.tenant_id, p.elicitation_id, exec);
  if (!pendingRow || pendingRow.conversation_id !== p.conversation_id)
    throw new ElicitationNotFoundError(p.elicitation_id);
  if (pendingRow.status === "pending")
    await assertHandoverPerson(exec, {
      tenant_id: p.tenant_id,
      input: pendingRow.input,
      principal: p.principal,
      actor_id: p.actor_id,
    });
  const linked = pendingRow.status === "pending" ? finalRunLinkUrl(pendingRow.input) : null;
  if (linked && interpretConfirmDecision(p.output) === "confirmed")
    throw new ElicitationValidationError(
      pendingRow.id,
      [{ name: "confirmed", message: `confirm this final run on its card in SubKit: ${linked}` }],
      {
        id: pendingRow.id,
        tool_name: pendingRow.tool_name,
        summary: pendingRow.summary,
        input: pendingRow.input,
      },
    );
  const confirmation =
    pendingRow.status === "pending" ? localConfirmationOf(pendingRow.input) : null;
  const local = confirmation
    ? {
        confirmation,
        state: await checkLocalDecision(exec, {
          tenant_id: p.tenant_id,
          conversation_id: p.conversation_id,
          principal: p.principal,
          confirmation,
          status: p.resolution_status ?? "resolved",
          decision: interpretConfirmDecision(p.output),
          now: p.now ?? new Date(),
        }),
      }
    : null;
  const decider =
    pendingRow.status === "pending"
      ? await assertTaskRunApprovalDecider(exec, p, pendingRow.input)
      : null;
  const state: SettleState = { taskRun, pendingRow, run_as: null, local };
  if (decider && !decider.decided_by_owner) {
    const requester = await rehydrateApprovalRequester(exec, {
      tenant_id: p.tenant_id,
      approval_id: decider.approval_id,
    });
    if (requester?.id !== decider.owner_id) throw new TaskRunApprovalUnavailableError();
    state.run_as = requester;
  }
  return decider?.trace_id
    ? await withContext({ audit_trace_id: decider.trace_id }, () =>
        settleElicitation(p, exec, state),
      )
    : await settleElicitation(p, exec, state);
}

interface SettleState {
  taskRun: TaskRunMarker | null;
  pendingRow: ElicitationRecord;
  run_as: ResolvedPrincipal | null;
  local: { confirmation: LocalConfirmation; state: "granted" | "declined" } | null;
}

async function settleElicitation(
  p: RespondElicitationParams,
  exec: Db,
  { taskRun, pendingRow, run_as, local }: SettleState,
): Promise<ConversationTurnOutcome> {
  const { resolveElicitation } = await import("../elicitations.ts");
  const acting = run_as ?? p.principal;
  const principal = taskRun ? requireTaskRunPrincipal(acting, taskRun) : acting;
  const run_actor_id = run_as ? run_as.id : p.actor_id;
  if (p.answer_actor.kind === "human" && p.answer_actor.via === "portal") {
    const [answerUser] = await exec
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          eq(users.id, p.answer_actor.user_id),
          eq(users.tenant_id, p.tenant_id),
          eq(users.status, "active"),
          isNull(users.deleted_at),
        ),
      )
      .limit(1);
    if (!answerUser) throw new ElicitationAnswerActorUnavailableError(p.answer_actor.user_id);
  }
  if (await reviewedSaveResume(exec, p, pendingRow)) {
    await transitionConversation(exec, {
      tenant_id: p.tenant_id,
      conversation_id: p.conversation_id,
      to: "active",
      set: { updated_at: new Date() },
    });
    return continueAfterDecision(p, exec, {
      principal,
      run_actor_id,
      resolved: pendingRow,
      decided_by: decidedByFor(p.actor_id, p.tenant_id, p.principal, p.answer_actor),
      shownOnce: [],
      autoPersist: { dispatched: false },
    });
  }
  const picked = run_as || taskRun ? null : await settleFinalRunPick(p, exec, pendingRow);
  if (picked) return picked;
  const output =
    pendingRow?.tool_name === "ask_user_confirm" ? normalizeConfirmOutput(p.output) : p.output;
  if (pendingRow && pendingRow.status === "pending") {
    const { validateElicitationAnswer } = await import("../tools/ask-user/validate-answer.ts");
    const verdict = validateElicitationAnswer(
      pendingRow.tool_name,
      pendingRow.input,
      output,
      p.resolution_status === "cancelled" ? null : p.reason,
    );
    if (!verdict.ok) {
      throw new ElicitationValidationError(p.elicitation_id, verdict.field_errors, {
        id: pendingRow.id,
        tool_name: pendingRow.tool_name,
        summary: pendingRow.summary,
        input: mergeFieldErrorsIntoInput(
          pendingRow.tool_name,
          pendingRow.input,
          verdict.field_errors,
        ),
      });
    }
  }
  const decided_by = decidedByFor(p.actor_id, p.tenant_id, p.principal, p.answer_actor);
  const resolveOutcome = await resolveElicitation(
    {
      tenant_id: p.tenant_id,
      id: p.elicitation_id,
      output,
      decided_by,
      ...(p.resolution_status ? { status: p.resolution_status } : {}),
      ...(p.reason ? { reason: p.reason } : {}),
      ...(local ? { local_confirmation_checked: true } : {}),
    },
    exec,
  );
  if (resolveOutcome.kind === "not_found") throw new ElicitationNotFoundError(p.elicitation_id);
  if (resolveOutcome.kind === "already_resolved") {
    const status =
      resolveOutcome.existing.status === "pending" ? "resolved" : resolveOutcome.existing.status;
    throw new ElicitationAlreadyResolvedError({
      elicitation_id: p.elicitation_id,
      status: status as "resolved" | "cancelled" | "timeout",
      previous_output: resolveOutcome.existing.output,
      previous_decision_reason: resolveOutcome.existing.decision_reason,
    });
  }
  const resolved = resolveOutcome.record;

  let originatingToolCall: {
    id: string;
    tool: string;
  } | null = null;
  if (resolved.tool_call_id) {
    const [toolCall] = await exec
      .select({
        id: conversationToolCalls.id,
        tool: conversationToolCalls.tool,
      })
      .from(conversationToolCalls)
      .where(
        and(
          eq(conversationToolCalls.id, resolved.tool_call_id),
          eq(conversationToolCalls.tenant_id, p.tenant_id),
        ),
      )
      .limit(1);
    originatingToolCall = toolCall ?? null;
  }

  if (originatingToolCall && handoverCardOf(resolved.input) === null) {
    const { recordTransition } = await import("../confirmation.ts");
    const to_state = confirmTransitionState(resolved.status, output);
    await recordTransition(exec, {
      tool_call_id: originatingToolCall.id,
      tenant_id: p.tenant_id,
      to_state,
      tool: originatingToolCall.tool,
      ...(p.actor_id ? { actor_id: p.actor_id } : {}),
      ...(isAskUserToolName(originatingToolCall.tool)
        ? {}
        : { conversation_id: p.conversation_id }),
      data: { elicitation_id: p.elicitation_id },
    });
  }

  if (local && resolved.tool_call_id && p.principal) {
    await recordLocalDecision(exec, {
      tenant_id: p.tenant_id,
      conversation_id: p.conversation_id,
      tool_call_id: resolved.tool_call_id,
      actor_id: p.principal.id,
      confirmation: local.confirmation,
      state: local.state,
      port: p.local_confirmations ?? NO_LOCAL_CONFIRMATION_PORT,
    });
  }

  const decisionLog = {
    conversation_id: p.conversation_id,
    approval_id: p.elicitation_id,
    actor_id: p.actor_id,
  };
  logElicitationDecided(resolved.status, resolved.tool_name, output, {
    ...decisionLog,
    ...(p.reason ? { reason: p.reason } : {}),
  });

  await transitionConversation(exec, {
    tenant_id: p.tenant_id,
    conversation_id: p.conversation_id,
    to: "active",
    set: { updated_at: new Date() },
  });

  const shownOnce: TurnEvent[] = [];
  const autoPersist = await applyElicitationOutcome({
    tenant_id: p.tenant_id,
    conversation_id: p.conversation_id,
    actor_id: run_actor_id,
    answer_actor: p.answer_actor,
    ...(principal !== undefined ? { principal } : {}),
    ...(p.surface ? { surface: p.surface } : {}),
    emitEvent: (event) => {
      if (p.onEvent) p.onEvent(event);
      else shownOnce.push(event);
    },
    output,
    elicitation: {
      id: resolved.id,
      tool_name: resolved.tool_name,
      input: resolved.input,
      tool_call_id: resolved.tool_call_id,
    },
    db: exec,
  });

  return continueAfterDecision(p, exec, {
    principal,
    run_actor_id,
    resolved,
    decided_by,
    shownOnce,
    autoPersist,
  });
}

async function settleFinalRunPick(
  p: RespondElicitationParams,
  exec: Db,
  row: ElicitationRecord,
): Promise<ConversationTurnOutcome | null> {
  if (row.status !== "pending" || !isFinalRunPick(row) || p.resolution_status === "cancelled")
    return null;
  const principal = p.principal;
  if (p.answer_actor.kind !== "human" || !principal) return null;
  const value = (p.output as { value?: unknown } | null)?.value;
  if (typeof value !== "string") return null;
  const receipt = await confirmPickedFinalRun(
    {
      tenant_id: p.tenant_id,
      conversation_id: p.conversation_id,
      pick: row,
      picked: value,
      principal,
    },
    exec,
    await finalRunFollowUp(exec, p.boss),
  );
  if (!receipt) return null;
  const { resolveElicitation } = await import("../elicitations.ts");
  await resolveElicitation(
    {
      tenant_id: p.tenant_id,
      id: row.id,
      output: { value },
      decided_by: { kind: "user", id: principal.id },
    },
    exec,
  );
  if (row.tool_call_id)
    await exec
      .update(conversationToolCalls)
      .set({ output: { ok: true, data: { value } }, outcome: "ok" })
      .where(
        and(
          eq(conversationToolCalls.tenant_id, p.tenant_id),
          eq(conversationToolCalls.id, row.tool_call_id),
        ),
      );
  const conv = await getConversation(p.tenant_id, p.conversation_id, exec);
  if (!conv) throw new ConversationNotFoundError(p.conversation_id);
  return { conversation: conv.conversation, result: { events: [], status: "active" } };
}

interface DecidedTurn {
  principal: ResolvedPrincipal | null | undefined;
  run_actor_id: string | null;
  resolved: ElicitationRecord;
  decided_by: ReturnType<typeof decidedByFor>;
  shownOnce: TurnEvent[];
  autoPersist: AutoPersistDispatch;
}

async function reviewedSaveResume(
  exec: Db,
  p: RespondElicitationParams,
  row: ElicitationRecord,
): Promise<boolean> {
  if (row.status !== "resolved" || row.tool_name !== "ask_user_confirm") return false;
  if (p.answer_actor.kind !== "human" || p.answer_actor.via !== "portal") return false;
  const output = row.output as { receipt_id?: unknown } | null;
  const receipt_id = typeof output?.receipt_id === "string" ? output.receipt_id : null;
  if (!receipt_id || !p.principal) return false;
  const [receipt] = await exec
    .select({ prepared_by: workflowReviewReceipts.prepared_by })
    .from(workflowReviewReceipts)
    .where(
      and(
        eq(workflowReviewReceipts.tenant_id, p.tenant_id),
        eq(workflowReviewReceipts.conversation_id, p.conversation_id),
        eq(workflowReviewReceipts.id, receipt_id),
        eq(workflowReviewReceipts.status, "completed"),
      ),
    )
    .limit(1);
  return receipt?.prepared_by === p.principal.id;
}

async function continueAfterDecision(
  p: RespondElicitationParams,
  exec: Db,
  { principal, run_actor_id, resolved, decided_by, shownOnce, autoPersist }: DecidedTurn,
): Promise<ConversationTurnOutcome> {
  const conv = await getConversation(p.tenant_id, p.conversation_id, exec);
  if (!conv) throw new Error("conversation not found");
  const askBeforeWriting = await askBeforeWritingFor(exec, {
    tenant_id: p.tenant_id,
    principal,
  });
  const savedDraft = z
    .object({
      workflow_id: z.string(),
      workflow_version_id: z.string(),
      persistence_kind: z.literal("draft"),
      activation_required: z.literal(true),
    })
    .safeParse(autoPersist.synthetic_result?.data);
  if (
    autoPersist.dispatched &&
    autoPersist.synthetic_result?.ok &&
    autoPersist.synthetic_result.tool === "save_workflow_draft" &&
    savedDraft.success &&
    conv.conversation.target_workflow_id === savedDraft.data.workflow_id &&
    conv.draft?.state?.persisted_resources.some(
      (resource) =>
        resource.kind === "workflow" &&
        resource.id === savedDraft.data.workflow_id &&
        resource.version_id === savedDraft.data.workflow_version_id &&
        resource.persistence_kind === "draft",
    )
  ) {
    return {
      conversation: conv.conversation,
      result: {
        events: [{ type: "committed", workflow_id: savedDraft.data.workflow_id }],
        status: "active",
        committed_workflow_id: savedDraft.data.workflow_id,
      },
    };
  }
  if (
    autoPersist.dispatched &&
    conv.conversation.status === "committed" &&
    conv.conversation.target_workflow_id
  ) {
    await auditAwait(
      {
        tenant_id: p.tenant_id,
        ...decidedByAuditActor(decided_by),
        action: AuditAction.CONVERSATION_COMMITTED,
        resource_type: "conversation",
        resource_id: p.conversation_id,
        result: "success",
        metadata: { workflow_id: conv.conversation.target_workflow_id },
      },
      exec,
    );
    return {
      conversation: conv.conversation,
      result: {
        events: [{ type: "committed", workflow_id: conv.conversation.target_workflow_id }],
        status: "committed",
        committed_workflow_id: conv.conversation.target_workflow_id,
      },
    };
  }

  const result = await runLoop({
    db: exec,
    tenant_id: p.tenant_id,
    conversation_id: p.conversation_id,
    actor_id: run_actor_id,
    ...(principal ? { principal } : {}),
    connector_id: conv.conversation.target_connector_id,
    workflow_id: conv.conversation.target_workflow_id,
    user_message: null,
    ...(resolved.status === "resolved" && isBusinessDecisionTool(resolved.tool_name)
      ? { resumed_answer: true }
      : {
          resumed_decision: resumedDecision(resolved.tool_name, resolved.status, resolved.output),
        }),
    turn_abort_ctrl: p.turn_abort_ctrl,
    ...(p.surface ? { surface: p.surface } : {}),
    ...(p.locale ? { locale: p.locale } : {}),
    ...(askBeforeWriting ? { ask_before_writing: true } : {}),
    ...(p.onEvent ? { onEvent: p.onEvent } : {}),
    ...(p.elicitationBridge ? { elicitationBridge: p.elicitationBridge } : {}),
  });
  const updated = await getConversation(p.tenant_id, p.conversation_id, exec);
  if (!updated) throw new Error("conversation disappeared");
  if (result.status === "committed" && result.committed_workflow_id) {
    await auditAwait(
      {
        tenant_id: p.tenant_id,
        ...decidedByAuditActor(decided_by),
        action: AuditAction.CONVERSATION_COMMITTED,
        resource_type: "conversation",
        resource_id: p.conversation_id,
        result: "success",
        metadata: { workflow_id: result.committed_workflow_id },
      },
      exec,
    );
  }
  return {
    conversation: updated.conversation,
    result: shownOnce.length > 0 ? { ...result, events: [...shownOnce, ...result.events] } : result,
  };
}

function resumedDecision(tool_name: string, recorded: string, output: unknown): ResumedDecision {
  const status = recorded === "cancelled" || recorded === "timeout" ? recorded : "resolved";
  const confirmed =
    output !== null && typeof output === "object" && "confirmed" in output
      ? (output as { confirmed?: unknown }).confirmed
      : undefined;
  return {
    tool_name,
    status,
    confirmed: typeof confirmed === "boolean" ? confirmed : status === "resolved" ? null : false,
  };
}

export {
  ElicitationActorMismatchError,
  ElicitationAnswerActorUnavailableError,
  ElicitationNotFoundError,
  ElicitationValidationError,
} from "../errors.ts";
