import { logger } from "../logging/index.ts";
import { recordPreviewJudgeVerdict } from "../observability/instrumentation.ts";
import { workflowSpecDigest } from "../workflows/core/spec.ts";
import type { WorkflowSpec } from "../workflows/draft-schemas.ts";
import type { WorkflowDef } from "../workflows/types.ts";
import { SPEC_GOAL_GUIDANCE } from "./authoring-spec.ts";
import {
  buildJudgeDefinitionSummary,
  buildJudgeStepArtifacts,
  judgePreview,
  type PreviewJudgeOutcome,
  workflowDefinitionFingerprint,
} from "./preview-judge.ts";
import type { JudgeBreakerState, JudgeVerdictMemo } from "./types.ts";

interface PreviewJudgeGateResult {
  judgeOutcome: PreviewJudgeOutcome | null;
  nextJudgeBreaker: JudgeBreakerState | undefined;
  warning: {
    step_key: null;
    code: "judge_goal_mismatch" | "judge_goal_unconfirmed";
    message: string;
  } | null;
}

function toVerdictMemo(fingerprint: string, outcome: PreviewJudgeOutcome): JudgeVerdictMemo | null {
  if (outcome.verdict === "skipped") return null;
  return {
    fingerprint,
    verdict: outcome.verdict,
    reason: outcome.reason,
    missing: outcome.missing,
  };
}

export async function runPreviewJudgeGate(p: {
  tenant_id: string;
  conversation_id: string;
  db: import("../db/client.ts").Db;
  goal: string | null;
  goal_confirmed?: boolean;
  spec?: WorkflowSpec | null;
  definition: WorkflowDef;
  steps: ReadonlyArray<Record<string, unknown>>;
  run_steps: Parameters<typeof buildJudgeStepArtifacts>[0];
  final_output?: unknown;
  output_schema?: Record<string, unknown> | null;
  final_output_held?: boolean;
  prior_breaker: JudgeBreakerState | null;
  signal?: AbortSignal;
}): Promise<PreviewJudgeGateResult> {
  if (!p.goal) {
    const judgeOutcome: PreviewJudgeOutcome = {
      verdict: "skipped",
      reason: "no_goal",
      next_action: SPEC_GOAL_GUIDANCE,
    };
    logger.warn({
      module: "conversation_tool",
      action: "judge.no_goal",
      msg: "green preview has no stashed goal — preview judge skipped, committing as before",
      tenant_id: p.tenant_id,
      conversation_id: p.conversation_id,
    });
    recordPreviewJudgeVerdict({ verdict: "skipped", blocked: false });
    return { judgeOutcome, nextJudgeBreaker: undefined, warning: null };
  }

  const fingerprint = p.spec
    ? `${workflowDefinitionFingerprint(p.definition)}:${workflowSpecDigest(p.spec).slice(0, 16)}`
    : workflowDefinitionFingerprint(p.definition);
  const memo = p.prior_breaker?.last_verdict ?? null;
  let judgeOutcome: PreviewJudgeOutcome;
  if (memo && memo.fingerprint === fingerprint) {
    judgeOutcome = { verdict: memo.verdict, reason: memo.reason, missing: memo.missing };
    logger.info({
      module: "conversation_tool",
      action: "judge.memoized",
      msg: "reusing the memoized judge verdict for an unchanged preview — judge LLM call skipped",
      tenant_id: p.tenant_id,
      conversation_id: p.conversation_id,
      verdict: memo.verdict,
      fingerprint,
    });
  } else {
    judgeOutcome = await judgePreview({
      goal: p.goal,
      ...(p.spec ? { acceptance: { outputs: p.spec.outputs, delivery: p.spec.delivery } } : {}),
      definition_summary: buildJudgeDefinitionSummary(p.steps as Array<Record<string, unknown>>),
      step_artifacts: buildJudgeStepArtifacts(p.run_steps),
      final_output: p.final_output,
      output_schema: p.output_schema ?? null,
      final_output_held: p.final_output_held === true,
      tenant_id: p.tenant_id,
      db: p.db,
      ...(p.signal ? { signal: p.signal } : {}),
    });
  }

  if (judgeOutcome.verdict === "skipped") {
    recordPreviewJudgeVerdict({ verdict: "skipped", blocked: false });
    return { judgeOutcome, nextJudgeBreaker: undefined, warning: null };
  }

  const nextJudgeBreaker: JudgeBreakerState = {
    blocks_since_commit: 0,
    last_verdict: toVerdictMemo(fingerprint, judgeOutcome),
  };
  if (judgeOutcome.verdict === "passes") {
    recordPreviewJudgeVerdict({ verdict: "passes", blocked: false });
    return { judgeOutcome, nextJudgeBreaker, warning: null };
  }

  recordPreviewJudgeVerdict({ verdict: judgeOutcome.verdict, blocked: false });
  logger.info({
    module: "conversation_tool",
    action: "judge.advisory",
    msg: "preview judge found gaps against the goal; shown as advice, the save is not blocked",
    tenant_id: p.tenant_id,
    conversation_id: p.conversation_id,
    verdict: judgeOutcome.verdict,
    goal_confirmed: p.goal_confirmed !== false,
    fingerprint,
  });
  const missing =
    judgeOutcome.missing.length > 0 ? ` Missing: ${judgeOutcome.missing.join("; ")}.` : "";
  return {
    judgeOutcome,
    nextJudgeBreaker,
    warning:
      p.goal_confirmed === false
        ? {
            step_key: null,
            code: "judge_goal_unconfirmed",
            message: `preview output may not satisfy the workflow's recorded goal (verdict: ${judgeOutcome.verdict}): ${judgeOutcome.reason}${missing} No person has confirmed this goal, so this is a hint: confirm the goal with the user before relying on it.`,
          }
        : {
            step_key: null,
            code: "judge_goal_mismatch",
            message: `preview output may not satisfy the user's goal (verdict: ${judgeOutcome.verdict}): ${judgeOutcome.reason}${missing} This is advice, not a block: the draft is saved and the final card shows it. Tell the user what is missing and fix it if they want.`,
          },
  };
}
