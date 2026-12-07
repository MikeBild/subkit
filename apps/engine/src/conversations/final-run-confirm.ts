import { FINAL_RUN_PICK_COPY, FINAL_RUN_PICK_KIND } from "@shared/i18n/final-run-pick.ts";
import { type FinalRunReply, finalRunReply } from "@shared/typed-reply.ts";
import { and, eq } from "drizzle-orm";
import type { ResolvedPrincipal } from "../auth/types.ts";
import type { Db } from "../db/client.ts";
import { conversationElicitations, toolApprovalRules } from "../db/schema/index.ts";
import { pairApprovalRequired } from "../identity/approval-policy.ts";
import { logger } from "../logging/index.ts";
import type { WorkflowReviewReceipt } from "../workflows/review-receipt.ts";
import { type ElicitationRecord, listElicitationsForConversation } from "./elicitations.ts";
import { transitionConversation } from "./persistence/conversation-status.ts";
import { appendMessage, insertToolCall, updateToolCallOutput } from "./persistence/index.ts";
import type { FinalizeFollowUp } from "./persistence/workflow-review-run.ts";
import { readTaskRunScope } from "./service/task-run-access.ts";
import {
  finalizeConfirmedReview,
  prepareWorkflowReview,
  principalReviewSession,
  WorkflowReviewError,
} from "./workflow-review.ts";

type Question = Pick<ElicitationRecord, "tool_name" | "input">;

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function isFinalRunCard(question: Question): boolean {
  return (
    question.tool_name === "ask_user_confirm" &&
    record(record(question.input)?.commit_intent)?.kind === "save_workflow_draft"
  );
}

export function isFinalRunPick(question: Question): boolean {
  return (
    question.tool_name === "ask_user_choice" && record(question.input)?.kind === FINAL_RUN_PICK_KIND
  );
}

export function finalRunActions(
  receipt: Pick<WorkflowReviewReceipt, "suggested_actions">,
  pair: boolean,
): {
  activate: boolean;
  grant: NonNullable<WorkflowReviewReceipt["suggested_actions"]["grant"]> | null;
  schedule: WorkflowReviewReceipt["suggested_actions"]["schedule"];
} {
  const suggested = receipt.suggested_actions.grant;
  const grant = suggested ? { ...suggested, valid_until: null, max_runs: null } : null;
  return {
    activate: grant !== null,
    grant,
    schedule: grant && !pair ? receipt.suggested_actions.schedule : null,
  };
}

export interface FinalRunConfirmation {
  tenant_id: string;
  conversation_id: string;
  elicitation_id: string;
  principal: ResolvedPrincipal;
  reply: FinalRunReply;
  source: "typed" | "rule";
  rule?: { id: string; name: string } | null;
}

export async function confirmFinalRunCard(
  p: FinalRunConfirmation,
  db: Db,
  after?: FinalizeFollowUp,
): Promise<WorkflowReviewReceipt | null> {
  const session = principalReviewSession(p.principal);
  if (!session) return null;
  const base = {
    tenant_id: p.tenant_id,
    conversation_id: p.conversation_id,
    principal: p.principal,
    session_id: session.session_id,
  };
  try {
    let reviewed = await prepareWorkflowReview(
      { ...base, raw: { elicitation_id: p.elicitation_id } },
      db,
    );
    let start_run = false;
    if (p.reply === "run") {
      const actions = finalRunActions(reviewed, await pairApprovalRequired(db, p.tenant_id));
      if (actions.grant) {
        reviewed = await prepareWorkflowReview(
          { ...base, raw: { elicitation_id: p.elicitation_id, ...actions } },
          db,
        );
        start_run = reviewed.run_input_available;
      }
    }
    return await finalizeConfirmedReview(
      {
        tenant_id: p.tenant_id,
        conversation_id: p.conversation_id,
        receipt_id: reviewed.receipt_id,
        principal: p.principal,
        session,
        input: {
          expected_snapshot_digest: reviewed.snapshot_digest,
          save_only: p.reply === "save",
          start_run,
          approval_source: p.source,
          approval_rule: p.rule ?? null,
        },
      },
      db,
      after,
    );
  } catch (error) {
    if (!(error instanceof WorkflowReviewError)) throw error;
    logger.warn({
      module: "conversation",
      action: "final_run.confirm_refused",
      msg: "the final-run card stays open because its confirmation was refused",
      tenant_id: p.tenant_id,
      conversation_id: p.conversation_id,
      elicitation_id: p.elicitation_id,
      source: p.source,
      error_code: error.code,
    });
    return null;
  }
}

export type TypedFinalRun =
  | { kind: "confirmed"; receipt: WorkflowReviewReceipt }
  | { kind: "asked"; elicitation_id: string };

async function askWhichCard(
  p: { tenant_id: string; conversation_id: string; locale: "de" | "en" },
  open: readonly ElicitationRecord[],
  reply: FinalRunReply,
  db: Db,
): Promise<string> {
  const copy = FINAL_RUN_PICK_COPY[p.locale];
  const input = {
    kind: FINAL_RUN_PICK_KIND,
    question: copy.question,
    reply,
    options: open.map((card) => ({ value: card.id, label: card.summary })),
  };
  return db.transaction(async (tx) => {
    const messageId = await appendMessage(tx, p.tenant_id, p.conversation_id, "assistant", {
      text: copy.question,
      fast_path: true,
    });
    const toolCallId = await insertToolCall(tx, {
      tenant_id: p.tenant_id,
      conversation_id: p.conversation_id,
      parent_message_id: messageId,
      tool: "ask_user_choice",
      input,
      approval_required: false,
    });
    const [pick] = await tx
      .insert(conversationElicitations)
      .values({
        tenant_id: p.tenant_id,
        conversation_id: p.conversation_id,
        tool_call_id: toolCallId,
        parent_message_id: messageId,
        tool_name: "ask_user_choice",
        summary: copy.summary,
        input,
        status: "pending",
      })
      .returning({ id: conversationElicitations.id });
    if (!pick) throw new Error("final-run pick insert returned no row");
    await updateToolCallOutput(
      tx,
      toolCallId,
      { status: "awaiting_input", elicitation_id: pick.id },
      "pending",
    );
    await transitionConversation(tx, {
      tenant_id: p.tenant_id,
      conversation_id: p.conversation_id,
      to: "awaiting_input",
      set: { updated_at: new Date() },
    });
    return pick.id;
  });
}

export async function answerTypedFinalRun(
  p: {
    tenant_id: string;
    conversation_id: string;
    principal: ResolvedPrincipal;
    message: string;
    locale: "de" | "en";
  },
  db: Db,
  after?: FinalizeFollowUp,
): Promise<TypedFinalRun | null> {
  const reply = finalRunReply(p.message);
  if (!reply || !principalReviewSession(p.principal)) return null;
  if (await readTaskRunScope(db, p.tenant_id, p.conversation_id)) return null;
  const open = (await listElicitationsForConversation(p.tenant_id, p.conversation_id, db)).filter(
    (question) => question.status === "pending",
  );
  const cards = open.filter(isFinalRunCard);
  if (cards.length === 0) return null;
  const [only] = open;
  if (open.length === 1 && only) {
    const receipt = await confirmFinalRunCard(
      {
        tenant_id: p.tenant_id,
        conversation_id: p.conversation_id,
        elicitation_id: only.id,
        principal: p.principal,
        reply,
        source: "typed",
      },
      db,
      after,
    );
    return receipt ? { kind: "confirmed", receipt } : null;
  }
  const asked = open.find(isFinalRunPick);
  if (asked) return { kind: "asked", elicitation_id: asked.id };
  const choices = open.filter((question) => !isFinalRunPick(question));
  return { kind: "asked", elicitation_id: await askWhichCard(p, choices, reply, db) };
}

export async function confirmPickedFinalRun(
  p: {
    tenant_id: string;
    conversation_id: string;
    pick: ElicitationRecord;
    picked: string;
    principal: ResolvedPrincipal;
  },
  db: Db,
  after?: FinalizeFollowUp,
): Promise<WorkflowReviewReceipt | null> {
  const open = (await listElicitationsForConversation(p.tenant_id, p.conversation_id, db)).filter(
    (question) => question.status === "pending",
  );
  const card = open.find((question) => question.id === p.picked && isFinalRunCard(question));
  if (!card) return null;
  const reply = record(p.pick.input)?.reply === "save" ? "save" : "run";
  return confirmFinalRunCard(
    {
      tenant_id: p.tenant_id,
      conversation_id: p.conversation_id,
      elicitation_id: card.id,
      principal: p.principal,
      reply,
      source: "typed",
    },
    db,
    after,
  );
}

export async function confirmFinalRunByRule(
  p: { tenant_id: string; conversation_id: string; principal: ResolvedPrincipal },
  db: Db,
  after?: FinalizeFollowUp,
): Promise<WorkflowReviewReceipt | null> {
  const session = principalReviewSession(p.principal);
  if (!session || (await readTaskRunScope(db, p.tenant_id, p.conversation_id))) return null;
  const open = (await listElicitationsForConversation(p.tenant_id, p.conversation_id, db)).filter(
    (question) => question.status === "pending",
  );
  const [card] = open;
  if (open.length !== 1 || !card || !isFinalRunCard(card)) return null;
  let probe: WorkflowReviewReceipt;
  try {
    probe = await prepareWorkflowReview(
      {
        tenant_id: p.tenant_id,
        conversation_id: p.conversation_id,
        principal: p.principal,
        session_id: session.session_id,
        raw: { elicitation_id: card.id },
      },
      db,
    );
  } catch (error) {
    if (error instanceof WorkflowReviewError) return null;
    throw error;
  }
  if (probe.approval.reason !== "rule") return null;
  const rule = await coveringRuleName(db, p.tenant_id, probe);
  if (!rule) return null;
  return confirmFinalRunCard(
    {
      tenant_id: p.tenant_id,
      conversation_id: p.conversation_id,
      elicitation_id: card.id,
      principal: p.principal,
      reply: "run",
      source: "rule",
      rule,
    },
    db,
    after,
  );
}

async function coveringRuleName(
  db: Db,
  tenant_id: string,
  receipt: WorkflowReviewReceipt,
): Promise<{ id: string; name: string } | null> {
  const rule_id = receipt.approval.rule_id;
  if (!rule_id) return null;
  const [rule] = await db
    .select({
      id: toolApprovalRules.id,
      scope: toolApprovalRules.scope,
      quote: toolApprovalRules.source_quote,
    })
    .from(toolApprovalRules)
    .where(and(eq(toolApprovalRules.tenant_id, tenant_id), eq(toolApprovalRules.id, rule_id)))
    .limit(1);
  if (!rule) return null;
  return { id: rule.id, name: rule.quote ?? rule.scope.target ?? rule.scope.tool };
}

export async function finalRunFollowUp(db: Db): Promise<FinalizeFollowUp> {
  const [{ getBoss }, { enqueueElicitationResume }] = await Promise.all([
    import("../queue/boss.ts"),
    import("../queue/approval-resume.ts"),
  ]);
  const boss = (() => {
    try {
      return getBoss();
    } catch {
      return undefined;
    }
  })();
  if (!boss) return { boss: undefined };
  return { boss, resume: (request) => enqueueElicitationResume(request, db, boss) };
}
