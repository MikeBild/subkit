import { FINAL_RUN_CARD_COPY } from "@shared/i18n/final-run-pick.ts";
import type { ResolvedPrincipal } from "../auth/index.ts";
import type { Db } from "../db/index.ts";
import { logger } from "../logging/index.ts";
import { loadDraft } from "./draft.ts";
import { type ElicitationRecord, listElicitationsForConversation } from "./elicitations.ts";
import { isFinalRunCard } from "./final-run-confirm.ts";
import {
  FINAL_RUN_CARD_FOLLOWS,
  finalRunCardReachable,
  finalRunDraftDigest,
  finalRunNeedsLink,
  hasWorkflowEdit,
} from "./final-run-draft.ts";
import { expireDueFinalRunCards } from "./final-run-expiry.ts";
import { requestFinalRunLink } from "./final-run-link.ts";
import { detectUserIntent } from "./intent-detector.ts";
import type { RunLoopResult } from "./loop/types.ts";
import { modelUnchecked } from "./model-trust.ts";
import {
  conversationWorkflowTarget,
  insertFinalRunCard,
  workflowStillNew,
} from "./persistence/final-run-store.ts";
import { readTaskRunScope } from "./service/task-run-access.ts";
import type { DraftDocument, TurnEvent } from "./types.ts";

function digestOf(input: unknown): unknown {
  return input !== null && typeof input === "object" && !Array.isArray(input)
    ? (input as { draft_digest?: unknown }).draft_digest
    : undefined;
}

function promisedWorkflow(events: readonly TurnEvent[]): string | null {
  for (const event of [...events].reverse()) {
    if (event.type !== "tool_result") continue;
    const output = event.output as { status?: unknown; workflow_id?: unknown; data?: unknown };
    const data = (output?.data && typeof output.data === "object" ? output.data : output) as {
      status?: unknown;
      workflow_id?: unknown;
    } | null;
    if (data?.status === FINAL_RUN_CARD_FOLLOWS.status && typeof data.workflow_id === "string")
      return data.workflow_id;
  }
  return null;
}

export function probedThisTurn(events: readonly TurnEvent[]): boolean {
  return events.some((event) => event.type === "tool_result" && event.tool === "dry_run_workflow");
}

const RUN_REQUEST =
  /\b(?:starte?|start|run|execute|f(?:\u00fc|ue)hre?|ausf(?:\u00fc|ue)hren|schalte?|turn|switch)\b|\bmach\w*\b.{0,30}\b(?:an|ein|on)\b/iu;

export function asksToRun(text: string | null | undefined): boolean {
  if (!text?.trim()) return false;
  const intent = detectUserIntent(text);
  if (intent.suppressExecution || intent.suppressLiveExecution) return false;
  return intent.forceTool === "run_workflow" || RUN_REQUEST.test(text);
}

function answeredForDraft(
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

const JUDGE_HINTS: ReadonlySet<string> = new Set(["judge_goal_mismatch", "judge_goal_unconfirmed"]);

export function finalCardNotes(
  tenantId: string,
  draft: Pick<DraftDocument, "latest_preview">,
): { model_trust?: "unchecked"; judge?: "gap" } {
  return {
    ...(modelUnchecked(tenantId) ? { model_trust: "unchecked" as const } : {}),
    ...(draft.latest_preview?.warnings?.some((warning) => JUDGE_HINTS.has(warning.code ?? ""))
      ? { judge: "gap" as const }
      : {}),
  };
}

export interface FinalRunOpenParams {
  db: Db;
  tenant_id: string;
  conversation_id: string;
  principal?: ResolvedPrincipal | null;
  locale?: "de" | "en";
  surface?: string;
  user_message?: string | null;
  onEvent?: (event: TurnEvent) => void;
}

export async function openFinalRunCardAfterTurn(
  p: FinalRunOpenParams,
  result: RunLoopResult,
): Promise<RunLoopResult> {
  if (result.status === "awaiting_input" || result.status === "abandoned") return result;
  if (!p.principal || !finalRunCardReachable(p.surface, p.principal)) return result;
  if (await readTaskRunScope(p.db, p.tenant_id, p.conversation_id)) return result;
  const draft = await loadDraft(p.tenant_id, p.conversation_id, p.db, p.principal);
  const digest = finalRunDraftDigest(draft);
  if (!digest) return result;
  const promised = promisedWorkflow(result.events);
  const target =
    promised ?? (await conversationWorkflowTarget(p.db, p.tenant_id, p.conversation_id));
  if (
    !promised &&
    target &&
    !(await hasWorkflowEdit(p.db, p.tenant_id, draft, target)) &&
    !(await workflowStillNew(p.db, p.tenant_id, target))
  )
    return result;
  await expireDueFinalRunCards(p.db, p);
  const questions = await listElicitationsForConversation(p.tenant_id, p.conversation_id, p.db);
  if (questions.some((question) => question.status === "pending")) return result;
  if (!promised && answeredForDraft(questions, digest, p.user_message)) return result;
  const link = finalRunNeedsLink(p.principal)
    ? await requestFinalRunLink(p.db, {
        principal: p.principal,
        surface: p.surface,
        conversation_id: p.conversation_id,
        draft_digest: digest,
      })
    : null;
  if (finalRunNeedsLink(p.principal) && !link) return result;
  const copy = FINAL_RUN_CARD_COPY[p.locale ?? "de"];
  const text = link ? copy.linkText : probedThisTurn(result.events) ? copy.probed : copy.ready;
  const input = {
    question: copy.question,
    kind: "save_workflow_draft",
    summary: copy.summary,
    commit_intent: { kind: "save_workflow_draft", payload: {}, description: copy.summary },
    draft_digest: digest,
    ...finalCardNotes(p.tenant_id, draft),
    ...link?.fields,
  };
  const opened = await insertFinalRunCard(p.db, {
    ...(link ? { id: link.elicitation_id } : {}),
    tenant_id: p.tenant_id,
    conversation_id: p.conversation_id,
    text,
    summary: copy.summary,
    input,
  });
  logger.info({
    module: "conversation",
    action: "final_run.card_opened",
    msg: "the successful workflow trial opened its final-run card",
    tenant_id: p.tenant_id,
    conversation_id: p.conversation_id,
    elicitation_id: opened.elicitation_id,
    workflow_id: target,
  });
  const events: TurnEvent[] = [
    { type: "message", role: "assistant", content: text, id: opened.message_id },
    {
      type: "tool_call_start",
      call_id: opened.tool_call_id,
      tool: "ask_user_confirm",
      input_partial: input,
      parent_message_id: opened.message_id,
    },
    {
      type: "tool_call_end",
      call_id: opened.tool_call_id,
      input,
      parent_message_id: opened.message_id,
    },
    {
      type: "elicit_request",
      elicitation_id: opened.elicitation_id,
      tool_call_id: opened.tool_call_id,
      tool_name: "ask_user_confirm",
      summary: copy.summary,
      input,
      parent_message_id: opened.message_id,
    },
    { type: "completed", status: "awaiting_input" },
  ];
  for (const event of events) p.onEvent?.(event);
  return {
    ...result,
    events: [...result.events, ...events],
    status: "awaiting_input",
    pending_elicitation_id: opened.elicitation_id,
  };
}
