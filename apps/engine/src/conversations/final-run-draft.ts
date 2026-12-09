import type { ResolvedPrincipal } from "../auth/index.ts";
import { engineUrlFromConfig } from "../config/index.ts";
import { workflowJsonDigest } from "../workflows/index.ts";
import { principalReviewSession } from "./persistence/workflow-review-view.ts";
import type { DraftDocument } from "./types.ts";

export function finalRunDraftDigest(draft: DraftDocument): string | null {
  const workflow = draft.workflow;
  if (!workflow?.name || !Array.isArray(workflow.steps) || workflow.steps.length === 0) return null;
  const state = draft.state;
  const previewed = state?.checkpoints.workflow_previewed;
  if (
    draft.latest_preview?.ok !== true ||
    previewed?.ok !== true ||
    previewed.mutation_seq !== state?.workflow_mutation_seq
  )
    return null;
  return workflowJsonDigest(workflow);
}

export function rendersFinalRunCard(surface: string | undefined): boolean {
  return surface === undefined || surface === "web";
}

export function finalRunNeedsLink(principal: ResolvedPrincipal | null | undefined): boolean {
  return (
    principal?.kind === "user" &&
    principalReviewSession(principal) === null &&
    engineUrlFromConfig() !== undefined
  );
}

export function finalRunCardReachable(
  surface: string | undefined,
  principal: ResolvedPrincipal | null | undefined,
): boolean {
  if (principalReviewSession(principal) !== null) return rendersFinalRunCard(surface);
  return finalRunNeedsLink(principal);
}

export function hasWorkflowEdit(draft: DraftDocument, workflowId: string): boolean {
  const state = draft.state;
  const bound = state?.persisted_resources.find(
    (resource) => resource.kind === "workflow" && resource.id === workflowId,
  );
  if (!state || !bound) return false;
  const saved = state.checkpoints.workflow_persisted;
  return Boolean(
    (bound.draft_version_id &&
      bound.draft_version_id === bound.version_id &&
      bound.draft_version_id !== bound.current_version_id) ||
      (saved && state.workflow_mutation_seq > saved.mutation_seq),
  );
}

export function finalRunCardFollows(p: {
  surface: string | undefined;
  principal: ResolvedPrincipal | null | undefined;
  draft: DraftDocument;
  workflow_id: string;
  active: boolean;
}): boolean {
  const bound = p.draft.state?.persisted_resources.find(
    (resource) => resource.kind === "workflow" && resource.id === p.workflow_id,
  );
  return (
    (!p.active || hasWorkflowEdit(p.draft, p.workflow_id)) &&
    finalRunCardReachable(p.surface, p.principal) &&
    bound !== undefined &&
    finalRunDraftDigest(p.draft) !== null
  );
}

export const FINAL_RUN_CARD_FOLLOWS = {
  status: "final_run_card_follows",
  user_action: "final_run_card",
  message:
    "The reviewed draft is ready for confirmation. After your reply the engine shows its one final card: one click saves it, turns it on in production and runs it once. Do not call run_workflow, review_workflow_automation or ask_user_confirm for it. Reply in the user's language in one short sentence with the trial result and that the card below finishes it.",
  next_best_actions: [],
} as const;
