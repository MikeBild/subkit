import type { ResolvedPrincipal } from "../auth/index.ts";
import { engineUrlFromConfig } from "../config/index.ts";
import type { Db } from "../db/index.ts";
import { workflowJsonDigest } from "../workflows/index.ts";
import { workflowCurrentVersionId } from "./persistence/final-run-store.ts";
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

export async function hasWorkflowEdit(
  db: Db,
  tenantId: string,
  draft: DraftDocument,
  workflowId: string,
): Promise<boolean> {
  const state = draft.state;
  const bound = state?.persisted_resources.find(
    (resource) => resource.kind === "workflow" && resource.id === workflowId,
  );
  if (!state || !bound) return false;
  const saved = state.checkpoints.workflow_persisted;
  if (saved && state.workflow_mutation_seq > saved.mutation_seq) return true;
  if (!bound.draft_version_id || bound.draft_version_id !== bound.version_id) return false;
  return (await workflowCurrentVersionId(db, tenantId, workflowId)) !== bound.version_id;
}

export async function finalRunCardFollows(p: {
  db: Db;
  tenant_id: string;
  surface: string | undefined;
  principal: ResolvedPrincipal | null | undefined;
  draft: DraftDocument;
  workflow_id: string;
  active: boolean;
}): Promise<boolean> {
  const bound = p.draft.state?.persisted_resources.find(
    (resource) => resource.kind === "workflow" && resource.id === p.workflow_id,
  );
  return (
    (!p.active || (await hasWorkflowEdit(p.db, p.tenant_id, p.draft, p.workflow_id))) &&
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

const TURN_ON_MESSAGE =
  "The reviewed draft is ready for confirmation. After your reply the engine shows its one final card: one click saves it and turns it on in production; it then runs at its next trigger. Do not call run_workflow, review_workflow_automation or ask_user_confirm for it. Reply in the user's language in one short sentence with the trial result and that the card below finishes it.";

export function finalRunCardFollowsResult(mode: "run" | "turn_on", workflow_id: string) {
  return {
    ...FINAL_RUN_CARD_FOLLOWS,
    ...(mode === "turn_on" ? { message: TURN_ON_MESSAGE } : {}),
    workflow_id,
  };
}
