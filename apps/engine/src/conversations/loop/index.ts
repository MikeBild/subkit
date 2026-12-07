import { hasToolCall, stepCountIs } from "ai";
import { withTenantWork } from "../../execution/tenant-work.ts";
import {
  commitHostedTrialTurn,
  localModelTools,
  refundHostedTrialTurn,
} from "../../identity/index.ts";
import { contextCapFor, type ModelRouteTarget } from "../../llm/index.ts";
import { logger } from "../../logging/index.ts";
import { withHostedWork } from "../../queue/hosted-work.ts";
import { turnLoopBudgetStopCondition } from "../turn-helpers.ts";
import { withTurnFence } from "../turns.ts";
import { runTurnAttempts } from "./attempts.ts";
import { detectConnectorAuthoringIntent } from "./authoring-intent.ts";
import { closeTurnReply } from "./closing.ts";
import { creationUnfinished } from "./creation-request.ts";
import { finalizeTurn } from "./finalize.ts";
import { DEFAULT_BUDGET } from "./model-resolver.ts";
import { resolveTurnOutcome } from "./outcome.ts";
import { resolveTurnPalette } from "./palette.ts";
import { preflightTurn } from "./preflight.ts";
import { openTurn } from "./prepare.ts";
import { emitPreparing, preparingEvent } from "./preparing.ts";
import { assembleTurnPrompt } from "./prompt.ts";
import { reviewTurnReply } from "./review.ts";
import { resolveTurnSkills } from "./skills.ts";
import {
  abstainedStopCondition,
  askedQuestionStopCondition,
  automationReviewStopCondition,
  committedStopCondition,
  noProgressRepairStopCondition,
  pausedStopCondition,
} from "./stop-conditions.ts";
import type {
  RunLoopParams,
  RunLoopResult,
  TurnBase,
  TurnEnv,
  TurnSkills,
  TurnState,
  TurnStopConditions,
} from "./types.ts";

async function settleHostedTrialMessageSlot(env: TurnEnv): Promise<void> {
  if (!env.route.funded_trial) return;
  const idempotency_key = `${env.p.conversation_id}:${env.currentTurn}:0`;
  if (env.signals.lastAssistantText.trim())
    await commitHostedTrialTurn(env.p.db, { tenant_id: env.p.tenant_id, idempotency_key });
  else await refundHostedTrialTurn(env.p.db, { tenant_id: env.p.tenant_id, idempotency_key });
}

export {
  _setConverseChunkTimeoutMsForTests,
  _setConverseFirstChunkTimeoutMsForTests,
  CONVERSE_CHUNK_TIMEOUT_MS,
  CONVERSE_FIRST_CHUNK_TIMEOUT_MS,
  CONVERSE_LOCAL_CHUNK_TIMEOUT_MS,
} from "./attempt.ts";
export type { RunLoopParams, RunLoopResult } from "./types.ts";

function turnStopConditions(budget: number): TurnStopConditions {
  return [
    stepCountIs(budget),
    hasToolCall("ask_user_choice"),
    hasToolCall("ask_user_multi"),
    askedQuestionStopCondition("ask_user_text"),
    askedQuestionStopCondition("ask_user_form"),
    hasToolCall("schedule_task_check"),
    abstainedStopCondition,
    pausedStopCondition,
    automationReviewStopCondition,
    committedStopCondition,
    turnLoopBudgetStopCondition,
    noProgressRepairStopCondition,
  ];
}

export async function runLoop(p: RunLoopParams): Promise<RunLoopResult> {
  try {
    return await withTenantWork(p.tenant_id, () =>
      withHostedWork(p.db, p.tenant_id, "chat", () =>
        withTurnFence(p.turn_abort_ctrl, () => runLoopAdmitted(p)),
      ),
    );
  } catch (error) {
    logger.warn({
      module: "llm",
      action: "converse.turn_failed",
      conversation_id: p.conversation_id,
      tenant_id: p.tenant_id,
      error: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }
}

async function runLoopAdmitted(p: RunLoopParams): Promise<RunLoopResult> {
  emitPreparing(p.onEvent, "context");
  const { base, state } = await openTurn(p, p.step_budget ?? DEFAULT_BUDGET);
  let skills: TurnSkills | undefined;
  const requiresTools =
    base.detectedIntent.forceTool !== undefined ||
    base.detectedIntent.requestExternalAction === true ||
    base.detectedIntent.requestExternalRead === true ||
    base.detectedIntent.startNewWorkflow === true ||
    detectConnectorAuthoringIntent(base.ingestedUserMessage) ||
    base.creationRequest !== null;
  const prepare = async (target: ModelRouteTarget) => {
    const textOnly = target.connection_id
      ? target.text_only === true
      : target.provider === "openai" &&
        (await localModelTools(p.db, p.tenant_id, target.model)) === false;
    const attempt = {
      ...base,
      textOnly,
      seedModel: target.model,
      route: {
        ...base.route,
        provider: target.provider,
        context_cap: target.context_cap ?? contextCapFor(target.model),
      },
    };
    let turnSkills: TurnSkills = { loadedSkillSlugs: [], loadedSlugMembership: [] };
    if (!textOnly && !skills) {
      base.events.push(preparingEvent("skills"));
      skills = await resolveTurnSkills(base, state);
    }
    if (!textOnly && skills) {
      turnSkills = skills;
    }
    base.events.push(preparingEvent("model"));
    const { prompt, activeConnectorId, recentToolCalls } = await assembleTurnPrompt(
      attempt,
      state,
      turnSkills,
    );
    const palette = await resolveTurnPalette(
      attempt,
      state,
      turnSkills,
      prompt,
      activeConnectorId,
      recentToolCalls,
    );
    const preflight = await preflightTurn(attempt, prompt);
    const env: TurnEnv = {
      ...attempt,
      ...palette,
      preferredTool:
        preflight.needsDestinationAnswer &&
        !palette.forceNoTools &&
        !palette.preferredTool &&
        palette.tools.ask_user_form
          ? "ask_user_form"
          : palette.preferredTool,
      prompt,
      contextCap: preflight.contextCap,
      estimatedPromptTokens: preflight.estimatedPromptTokens,
      stopWhen: turnStopConditions(base.budget),
    };
    return { env, messages: preflight.messages };
  };
  const first = await runTurnAttempts(base, state, prepare, { require_tools: requiresTools });
  const env = await continueCreationRequest(base, state, first, prepare);
  await closeTurnReply(env, state);
  await settleHostedTrialMessageSlot(env);
  await reviewTurnReply(env, state);
  const outcome = await resolveTurnOutcome(env, state);
  return finalizeTurn(env, state, outcome);
}

async function continueCreationRequest(
  base: TurnBase,
  state: TurnState,
  env: TurnEnv,
  prepare: Parameters<typeof runTurnAttempts>[2],
): Promise<TurnEnv> {
  if (
    base.route.funded_trial ||
    !base.creationRequest ||
    !creationUnfinished({
      kind: base.creationRequest,
      events: env.events,
      paletteTools: Object.keys(env.tools),
      pendingElicitation: Boolean(env.signals.pendingElicitation),
      committed: Boolean(env.signals.committed),
      stopped: state.cancelled || env.abort.signal.aborted,
      outputCut: Boolean(env.signals.outputCut),
      budget: base.budget,
    })
  ) {
    return env;
  }
  logger.info({
    module: "conversation",
    action: "loop.creation_request_continued",
    msg: "creation request ended without its trial output or a question — continuing once",
    conversation_id: base.p.conversation_id,
    tenant_id: base.p.tenant_id,
    kind: base.creationRequest,
  });
  base.stepRouterSignals.continueCreationRequest = base.creationRequest;
  return runTurnAttempts(base, state, prepare, { require_tools: true });
}
