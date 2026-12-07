import { and, eq } from "drizzle-orm";
import type { PgBoss } from "pg-boss";
import type { ResolvedPrincipal } from "../../auth/index.ts";
import {
  conversationToolCalls,
  type Db,
  type Executor,
  workflowReviewReceipts,
} from "../../db/index.ts";
import {
  assessAuthorityEnvironments,
  draftConnectorPromotions,
  type WorkflowReviewReceipt,
  workflowJsonDigest,
} from "../../workflows/index.ts";
import {
  continueConversationDevLiveTest,
  type LiveTestContinuationResult,
} from "../live-test-continuation.ts";
import type { DraftDocument } from "../types.ts";

type ReceiptView = (row: typeof workflowReviewReceipts.$inferSelect) => WorkflowReviewReceipt;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function reviewedRunInput(source: DraftDocument): { value: unknown; digest: string } | null {
  const preview = source.latest_preview;
  if (preview?.ok !== true || preview.mode === "schema_only" || preview.input === undefined)
    return null;
  return { value: preview.input, digest: workflowJsonDigest(preview.input) };
}

export async function environmentBlocks(tx: Executor, tenant_id: string, definition: unknown) {
  try {
    const assessed = await assessAuthorityEnvironments(tx, tenant_id, definition);
    return (["prod", "dev"] as const).flatMap((environment) =>
      assessed[environment].possible
        ? []
        : assessed[environment].reasons.map((reason) => ({
            environment,
            code: reason.code,
            step_id: reason.step_id,
            connector_name: reason.connector_name,
          })),
    );
  } catch {
    return [];
  }
}

export async function connectorsToPromote(tx: Executor, tenant_id: string, definition: unknown) {
  try {
    return (await draftConnectorPromotions(tx, tenant_id, definition)).map(
      ({ connector_id, slug, display_name }) => ({ connector_id, slug, display_name }),
    );
  } catch {
    return [];
  }
}

export interface ReviewResumeRequest {
  tenant_id: string;
  conversation_id: string;
  elicitation_id: string;
  approver_user_id: string | null;
  decision: "approve";
  principal: ResolvedPrincipal;
}

export interface FinalizeFollowUp {
  boss: PgBoss | undefined;
  resume?: (request: ReviewResumeRequest) => Promise<boolean>;
}

export interface FinalizedReview {
  view: WorkflowReviewReceipt;
  pair: boolean;
  first: boolean;
  elicitation_id: string | null;
  tool_call_id: string | null;
  run: { workflow_id: string; workflow_version_id: string } | null;
}

export function runView(outcome: LiveTestContinuationResult) {
  return {
    state: outcome.state,
    execution_id: "execution_id" in outcome ? (outcome.execution_id ?? null) : null,
    reason: outcome.state === "blocked" ? outcome.reason : null,
  };
}

async function recordRunOutcome(
  db: Db,
  p: { tenant_id: string; receipt_id: string },
  tool_call_id: string | null,
  run: ReturnType<typeof runView>,
  view: ReceiptView,
): Promise<WorkflowReviewReceipt | null> {
  const [row] = await db
    .select({ snapshot: workflowReviewReceipts.snapshot })
    .from(workflowReviewReceipts)
    .where(
      and(
        eq(workflowReviewReceipts.tenant_id, p.tenant_id),
        eq(workflowReviewReceipts.id, p.receipt_id),
      ),
    )
    .limit(1);
  if (!row) return null;
  const [stored] = await db
    .update(workflowReviewReceipts)
    .set({ snapshot: { ...(row.snapshot as Record<string, unknown>), run } })
    .where(
      and(
        eq(workflowReviewReceipts.tenant_id, p.tenant_id),
        eq(workflowReviewReceipts.id, p.receipt_id),
      ),
    )
    .returning();
  const callId =
    tool_call_id ??
    (typeof (row.snapshot as Record<string, unknown>).tool_call_id === "string"
      ? ((row.snapshot as Record<string, unknown>).tool_call_id as string)
      : null);
  if (callId) {
    const [call] = await db
      .select({ output: conversationToolCalls.output })
      .from(conversationToolCalls)
      .where(
        and(eq(conversationToolCalls.tenant_id, p.tenant_id), eq(conversationToolCalls.id, callId)),
      )
      .limit(1);
    const output = isRecord(call?.output) ? call.output : { ok: true };
    const data = isRecord(output.data) ? output.data : {};
    await db
      .update(conversationToolCalls)
      .set({ output: { ...output, data: { ...data, run } } })
      .where(
        and(eq(conversationToolCalls.tenant_id, p.tenant_id), eq(conversationToolCalls.id, callId)),
      );
  }
  return stored ? view(stored) : null;
}

export async function followUpReview(
  p: {
    tenant_id: string;
    conversation_id: string;
    receipt_id: string;
    principal: ResolvedPrincipal;
  },
  db: Db,
  finalized: FinalizedReview,
  after: FinalizeFollowUp | undefined,
  present: ReceiptView,
): Promise<WorkflowReviewReceipt> {
  let view = finalized.view;
  if (finalized.run) {
    const outcome = await continueConversationDevLiveTest({
      db,
      principal: p.principal,
      conversation_id: p.conversation_id,
      workflow_id: finalized.run.workflow_id,
      workflow_version_id: finalized.run.workflow_version_id,
      boss: after?.boss,
    });
    view =
      (await recordRunOutcome(db, p, finalized.tool_call_id, runView(outcome), present)) ?? view;
  }
  if (finalized.first && finalized.elicitation_id && after?.resume) {
    await after
      .resume({
        tenant_id: p.tenant_id,
        conversation_id: p.conversation_id,
        elicitation_id: finalized.elicitation_id,
        approver_user_id: p.principal.kind === "user" ? p.principal.id : null,
        decision: "approve",
        principal: p.principal,
      })
      .catch(() => false);
  }
  return view;
}

export function completedRun(
  snapshot: Record<string, unknown>,
  workflow_id: string | null,
): FinalizedReview["run"] {
  const recorded = isRecord(snapshot.run) && typeof snapshot.run.execution_id === "string";
  return snapshot.run_requested === true &&
    !recorded &&
    workflow_id &&
    typeof snapshot.saved_version_id === "string"
    ? { workflow_id, workflow_version_id: snapshot.saved_version_id }
    : null;
}
