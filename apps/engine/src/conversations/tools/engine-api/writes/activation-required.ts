import {
  finalRunCardFollows,
  finalRunCardFollowsResult,
  finalRunCardReachable,
  finalRunDraftDigest,
} from "../../../final-run-draft.ts";
import { finalRunCardMode } from "../../../final-run-mode.ts";
import { workflowStillNew } from "../../../persistence/final-run-store.ts";
import { dryRunWorkflowTool } from "../../dry-run-workflow.ts";
import type { ToolContext, ToolResult } from "../../index.ts";
import { openWorkflowDraftTool } from "../../open-workflow-draft.ts";
import { resolveConversationPrincipal } from "../../permission-gate.ts";
import { buildAutomationReview } from "../../review-workflow-automation.ts";

export async function finalRunCardInstead(
  ctx: ToolContext,
  versions: {
    workflow_id: string;
    draft_version_id: string | null;
    current_version_id: string | null;
  },
): Promise<Record<string, unknown> | null> {
  const follows = await finalRunCardFollows({
    db: ctx.db,
    tenant_id: ctx.tenant_id,
    surface: ctx.surface,
    principal: ctx.principal ?? (await resolveConversationPrincipal(ctx)),
    draft: ctx.getDraft(),
    workflow_id: versions.workflow_id,
    active: versions.current_version_id !== null,
  });
  if (!follows) return null;
  const mode = await finalRunCardMode({
    db: ctx.db,
    tenant_id: ctx.tenant_id,
    conversation_id: ctx.conversation_id,
    draft: ctx.getDraft(),
    workflow_id: versions.workflow_id,
    user_message: ctx.recentUserMessage ?? null,
  });
  return mode ? { ...finalRunCardFollowsResult(mode, versions.workflow_id), ...versions } : null;
}

async function holdsOwnCreation(ctx: ToolContext): Promise<boolean> {
  const draft = ctx.getDraft();
  if (finalRunDraftDigest(draft) === null) return false;
  const own = draft.state?.persisted_resources.find((resource) => resource.kind === "workflow");
  return workflowStillNew(ctx.db, ctx.tenant_id, own?.id ?? null);
}

export async function finalRunCardAfterTrial(
  ctx: ToolContext,
  versions: {
    workflow_id: string;
    draft_version_id: string | null;
    current_version_id: string | null;
  },
  input: unknown,
): Promise<ToolResult | null> {
  const principal = ctx.principal ?? (await resolveConversationPrincipal(ctx));
  if (!finalRunCardReachable(ctx.surface, principal)) return null;
  const bound = ctx
    .getDraft()
    .state?.persisted_resources.some(
      (resource) => resource.kind === "workflow" && resource.id === versions.workflow_id,
    );
  if (!bound) {
    if (await holdsOwnCreation(ctx)) return null;
    const opened = await openWorkflowDraftTool.execute(ctx, { workflow: versions.workflow_id });
    if (!opened.ok) return null;
  }
  const trial = await dryRunWorkflowTool.execute(ctx, input === undefined ? {} : { input });
  const follows = await finalRunCardInstead(ctx, versions);
  if (follows) return { ok: true, data: follows };
  return trial.ok ? null : trial;
}

export async function activationRequiredRefusal(
  ctx: ToolContext,
  versions: {
    workflow_id: string;
    draft_version_id: string | null;
    current_version_id: string | null;
  },
): Promise<Record<string, unknown>> {
  const review = await buildAutomationReview(ctx, versions.workflow_id);
  const where =
    review?.presentation === "automation_readiness_card"
      ? "The review card for it is shown in this chat with this result: one confirmation there applies it, and the confirmed version runs until someone revokes it. Point to that card in one short sentence. "
      : review?.review_url
        ? "Give the person review_url: there, signed in, one confirmation applies it, and the confirmed version runs until someone revokes it. "
        : "";
  return {
    error_code: "workflow_activation_required",
    message:
      `The saved change needs human review. ${where}` +
      "Never offer an API call, a command, or leaving the conversation as a way around it, and never run an older version instead. No live run has occurred. " +
      "To PREVIEW the saved change itself, use `dry_run_workflow`: it runs this chat's draft with writes held and activates nothing. " +
      (review?.saved_change && review.saved_change.environment_source !== "default"
        ? `Its environment ${review.saved_change.environment.toUpperCase()} follows from the ${review.saved_change.environment_source === "bindings" ? "connector bindings" : review.saved_change.environment_source}; do not ask the user for DEV or PROD. `
        : "") +
      "Reply in the user's language: one line that nothing was activated or run, what was checked, the number of open review issues with the main one, then one next step.",
    ...versions,
    next_best_actions: ["dry_run_workflow"],
    user_action: "review_saved_change_in_chat",
    ...(review?.saved_change
      ? {
          environment: review.saved_change.environment,
          environment_source: review.saved_change.environment_source,
        }
      : {}),
    ...(review?.review_url ? { review_url: review.review_url } : {}),
    ...(review ? { automation_review: review } : {}),
  };
}
