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
import { openFinalRunCardAfterTurn } from "../final-run-open.ts";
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
import { detectToolHallucinatedAbsence } from "./tool-not-available-guard.ts";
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

function turnStopConditions(budget: number, creationOpen: boolean): TurnStopConditions {
  return [
    stepCountIs(budget),
    askedQuestionStopCondition("ask_user_choice"),
    hasToolCall("ask_user_multi"),
    askedQuestionStopCondition("ask_user_text"),
    askedQuestionStopCondition("ask_user_form"),
    hasToolCall("schedule_task_check"),
    abstainedStopCondition,
    pausedStopCondition,
    automationReviewStopCondition,
    ...(creationOpen ? [] : [committedStopCondition]),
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
      prompt: preflight.prompt,
      contextCap: preflight.contextCap,
      estimatedPromptTokens: preflight.estimatedPromptTokens,
      stopWhen: turnStopConditions(base.budget, base.creationRequest !== null),
    };
    return { env, messages: preflight.messages };
  };
  const first = await runTurnAttempts(base, state, prepare, { require_tools: requiresTools });
  const continued = await continueCreationRequest(base, state, first, prepare);
  const env = await retryDeniedAvailableTool(base, state, continued, prepare);
  await closeTurnReply(env, state);
  await settleHostedTrialMessageSlot(env);
  await reviewTurnReply(env, state);
  const outcome = await resolveTurnOutcome(env, state);
  return openFinalRunCardAfterTurn(
    {
      db: p.db,
      tenant_id: p.tenant_id,
      conversation_id: p.conversation_id,
      principal: p.principal ?? null,
      ...(p.locale ? { locale: p.locale } : {}),
      ...(p.surface ? { surface: p.surface } : {}),
      ...(p.onEvent ? { onEvent: p.onEvent } : {}),
      user_message: p.user_message ?? null,
      model_unchecked: state.modelUnchecked,
    },
    await finalizeTurn(env, state, outcome),
  );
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
      canAuthor:
        !env.textOnly &&
        base.p.surface !== "chat" &&
        base.p.principal?.provider !== "chat" &&
        env.executionGate.reason !== "explicit_no_run",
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

async function retryDeniedAvailableTool(
  base: TurnBase,
  state: TurnState,
  env: TurnEnv,
  prepare: Parameters<typeof runTurnAttempts>[2],
): Promise<TurnEnv> {
  if (
    base.route.funded_trial ||
    base.stepRouterSignals.deniedAvailableTool !== undefined ||
    env.signals.pendingElicitation ||
    env.signals.committed ||
    env.signals.outputCut ||
    state.cancelled ||
    env.abort.signal.aborted
  )
    return env;
  const verdict = detectToolHallucinatedAbsence({
    assistantText: env.signals.lastAssistantText ?? "",
    palette: new Set(Object.keys(env.tools)),
  });
  if (!verdict.hallucinated || !verdict.toolName) return env;
  logger.info({
    module: "conversation",
    action: "loop.denied_available_tool_retried",
    msg: "reply called an available capability unavailable — retrying once with that tool",
    conversation_id: base.p.conversation_id,
    tenant_id: base.p.tenant_id,
    tool: verdict.toolName,
    capability: verdict.capability,
  });
  base.stepRouterSignals.deniedAvailableTool = verdict.toolName;
  return runTurnAttempts(base, state, prepare, { require_tools: true });
}
