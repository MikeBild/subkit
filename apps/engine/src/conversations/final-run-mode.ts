import { mentionsPreview, mentionsPreviewOnly } from "@shared/i18n/keep-off-phrases.ts";
import type { ResolvedPrincipal } from "../auth/index.ts";
import type { Db } from "../db/index.ts";
import { logger } from "../logging/index.ts";
import { resolveWorkflowReviewManifest } from "../workflows/index.ts";
import { type ElicitationRecord, listElicitationsForConversation } from "./elicitations.ts";
import { turnExecutionSuppression } from "./execution-suppression.ts";
import { isFinalRunCard } from "./final-run-confirm.ts";
import {
  FINAL_RUN_CARD_FOLLOWS,
  finalRunCardReachable,
  finalRunDraftDigest,
  hasWorkflowEdit,
} from "./final-run-draft.ts";
import { activateUnchangedRevision, UNCHANGED_EFFECTS_REASON } from "./final-run-unchanged.ts";
import { detectUserIntent } from "./intent-detector.ts";
import { workflowDefFromDraft } from "./persistence/commit-workflow.ts";
import { reviewedRunInput } from "./persistence/workflow-review-run.ts";
import type { DraftDocument } from "./types.ts";

export type FinalRunCardMode = "run" | "turn_on";

const RUN_REQUEST =
  /\b(?:starte?|start|run|execute|f(?:\u00fc|ue)hre?|ausf(?:\u00fc|ue)hren|schalte?|turn|switch)\b|\bmach\w*\b.{0,30}\b(?:an|ein|on)\b/iu;

export function asksToRun(text: string | null | undefined): boolean {
  if (!text?.trim()) return false;
  const intent = detectUserIntent(text);
  if (intent.suppressExecution || intent.suppressLiveExecution) return false;
  if (mentionsPreviewOnly(text)) return false;
  if (intent.forceTool === "run_workflow") return true;
  return mentionsPreview(text) || RUN_REQUEST.test(text);
}

function digestOf(input: unknown): unknown {
  return input !== null && typeof input === "object" && !Array.isArray(input)
    ? (input as { draft_digest?: unknown }).draft_digest
    : undefined;
}

export function answeredForDraft(
  questions: readonly ElicitationRecord[],
  digest: string,
  userMessage: string | null | undefined,
): boolean {
  const latest = questions.find(
    (question) => isFinalRunCard(question) && digestOf(question.input) === digest,
  );
  if (!latest || latest.status === "timeout") return false;
  return !asksToRun(userMessage);
}

export async function finalRunCardMode(p: {
  db: Db;
  tenant_id: string;
  conversation_id: string;
  draft: DraftDocument;
  workflow_id: string | null;
  user_message?: string | null;
  questions?: readonly ElicitationRecord[];
}): Promise<FinalRunCardMode | null> {
  const digest = finalRunDraftDigest(p.draft);
  if (!digest || !p.draft.workflow) return null;
  const suppression = await turnExecutionSuppression({
    db: p.db,
    tenant_id: p.tenant_id,
    conversation_id: p.conversation_id,
    recent_user_message: p.user_message ?? null,
  });
  if (suppression.live && !asksToRun(p.user_message)) return null;
  const questions =
    p.questions ?? (await listElicitationsForConversation(p.tenant_id, p.conversation_id, p.db));
  if (answeredForDraft(questions, digest, p.user_message)) return null;
  let eligible: boolean;
  try {
    eligible = (
      await resolveWorkflowReviewManifest(
        {
          tenant_id: p.tenant_id,
          workflow_id: p.workflow_id,
          definition: workflowDefFromDraft(p.draft.workflow),
          environment: "prod",
        },
        p.db,
      )
    ).eligible_for_repeated_runs;
  } catch (error) {
    logger.warn({
      module: "conversation",
      action: "final_run.mode_unavailable",
      msg: "the final card was not offered because its review manifest could not be resolved",
      tenant_id: p.tenant_id,
      conversation_id: p.conversation_id,
      err: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
  if (!eligible) return null;
  return reviewedRunInput(p.draft) ? "run" : "turn_on";
}

const TURN_ON_MESSAGE =
  "The reviewed draft is ready for confirmation. After your reply the engine shows its one final card: one click saves it and turns it on in production; it then runs at its next trigger. Do not call run_workflow, review_workflow_automation or ask_user_confirm for it. Reply in the user's language in one short sentence with the trial result and that the card below finishes it.";

export const UNCHANGED_REVISION_ACTIVATED = "activated_effects_unchanged";

const UNCHANGED_MESSAGE =
  "The changed version is live now. Its effects did not grow against the confirmed version (same connections, write targets, recipients and trigger), so the existing approval carried over and no final card is needed. Nothing ran now; it runs at its next trigger. Do not call run_workflow, review_workflow_automation or ask_user_confirm for it. Reply in the user's language in one short sentence: which version is live and that no new confirmation was needed.";

export async function finalRunCardPromise(p: {
  db: Db;
  tenant_id: string;
  conversation_id: string;
  surface: string | undefined;
  principal: ResolvedPrincipal | null | undefined;
  draft: DraftDocument;
  workflow_id: string;
  active: boolean;
  user_message?: string | null;
}) {
  const bound = p.draft.state?.persisted_resources.some(
    (resource) => resource.kind === "workflow" && resource.id === p.workflow_id,
  );
  if (!bound || !finalRunCardReachable(p.surface, p.principal)) return null;
  if (p.active && !(await hasWorkflowEdit(p.db, p.tenant_id, p.draft, p.workflow_id))) return null;
  const mode = await finalRunCardMode(p);
  if (!mode) return null;
  if (p.active && p.principal) {
    const unchanged = await activateUnchangedRevision(p.db, {
      tenant_id: p.tenant_id,
      conversation_id: p.conversation_id,
      workflow_id: p.workflow_id,
      principal: p.principal,
    });
    if (unchanged.kind === "activated")
      return {
        status: UNCHANGED_REVISION_ACTIVATED,
        reason: UNCHANGED_EFFECTS_REASON,
        workflow_id: unchanged.workflow_id,
        current_version_id: unchanged.workflow_version_id,
        previous_version_id: unchanged.previous_version_id,
        draft_version_id: null,
        version: unchanged.version,
        message: UNCHANGED_MESSAGE,
        next_best_actions: [],
      };
  }
  return {
    ...FINAL_RUN_CARD_FOLLOWS,
    ...(mode === "turn_on" ? { message: TURN_ON_MESSAGE } : {}),
    workflow_id: p.workflow_id,
  };
}
