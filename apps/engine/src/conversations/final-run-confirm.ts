import {
  FINAL_RUN_PICK_COPY,
  FINAL_RUN_PICK_KIND,
  finalRunRuleText,
} from "@shared/i18n/final-run-pick.ts";
import {
  type FinalRunReply,
  finalRunReply,
  isFinalRunCard,
  isFinalRunPick,
} from "@shared/typed-reply.ts";
import type { PgBoss } from "pg-boss";
import type { ResolvedPrincipal } from "../auth/index.ts";
import type { Db } from "../db/index.ts";
import { pairApprovalRequired } from "../identity/index.ts";
import { logger } from "../logging/index.ts";
import type { WorkflowReviewReceipt } from "../workflows/index.ts";
import { type ElicitationRecord, listElicitationsForConversation } from "./elicitations.ts";
import { expireDueFinalRunCards } from "./final-run-expiry.ts";
import {
  connectorNames,
  insertFinalRunPick,
  rewriteFinalRunCardText,
} from "./persistence/final-run-store.ts";
import { appendMessage } from "./persistence/index.ts";
import type { FinalizeFollowUp } from "./persistence/workflow-review-run.ts";
import {
  type ApprovalRuleCover,
  principalReviewSession,
} from "./persistence/workflow-review-view.ts";
import { readTaskRunScope } from "./service/task-run-access.ts";
import {
  finalizeConfirmedReview,
  prepareWorkflowReview,
  WorkflowReviewError,
} from "./workflow-review.ts";

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export { isFinalRunCard, isFinalRunPick };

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
  rule?: ApprovalRuleCover | null;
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
  return insertFinalRunPick(db, {
    tenant_id: p.tenant_id,
    conversation_id: p.conversation_id,
    question: copy.question,
    summary: copy.summary,
    input,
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
  await expireDueFinalRunCards(db, p);
  const open = (await listElicitationsForConversation(p.tenant_id, p.conversation_id, db)).filter(
    (question) => question.status === "pending",
  );
  const cards = open.filter(isFinalRunCard);
  if (cards.length === 0) return null;
  let said = false;
  const say = async () => {
    if (said) return;
    said = true;
    await appendMessage(db, p.tenant_id, p.conversation_id, "user", { text: p.message });
  };
  const [only] = open;
  if (open.length === 1 && only) {
    const resume = after?.resume;
    const ordered: FinalizeFollowUp | undefined =
      after && resume
        ? {
            ...after,
            resume: async (request) => {
              await say();
              return resume(request);
            },
          }
        : after;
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
      ordered,
    );
    if (!receipt) return null;
    await say();
    return { kind: "confirmed", receipt };
  }
  await say();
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
  p: {
    tenant_id: string;
    conversation_id: string;
    principal: ResolvedPrincipal;
    locale?: "de" | "en";
  },
  db: Db,
  after?: FinalizeFollowUp,
): Promise<WorkflowReviewReceipt | null> {
  const session = principalReviewSession(p.principal);
  if (!session || (await readTaskRunScope(db, p.tenant_id, p.conversation_id))) return null;
  await expireDueFinalRunCards(db, p);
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
  const receipt = await confirmFinalRunCard(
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
  if (receipt && card.parent_message_id)
    await rewriteFinalRunCardText(db, {
      tenant_id: p.tenant_id,
      conversation_id: p.conversation_id,
      message_id: card.parent_message_id,
      text: finalRunRuleText(p.locale ?? "de", rule.name),
    });
  return receipt;
}

async function coveringRuleName(
  db: Db,
  tenant_id: string,
  receipt: WorkflowReviewReceipt,
): Promise<ApprovalRuleCover | null> {
  const ids = receipt.approval.rule_ids ?? [];
  const revision = receipt.approval.revision;
  if (ids.length === 0 || revision === undefined) return null;
  const connectorIds = ids
    .map((id) => id.split("|")[1])
    .filter((id): id is string => !!id && id !== "*");
  const named = await connectorNames(db, tenant_id, connectorIds);
  const name = ids
    .map((id) => {
      const [area = "", connector = "*", operation = "*"] = id.split("|");
      if (operation !== "*") return operation;
      return named.find((row) => row.id === connector)?.name ?? area;
    })
    .join(", ");
  return { ids, revision, name };
}

export async function finalRunFollowUp(db: Db, given?: PgBoss): Promise<FinalizeFollowUp> {
  const { getBoss, enqueueElicitationResume } = await import("../queue/index.ts");
  const boss =
    given ??
    (() => {
      try {
        return getBoss();
      } catch {
        return undefined;
      }
    })();
  if (!boss) return { boss: undefined };
  return { boss, resume: (request) => enqueueElicitationResume(request, db, boss) };
}
