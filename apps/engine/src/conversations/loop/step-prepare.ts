import type { LanguageModel, ModelMessage, StepResult, ToolSet } from "ai";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { conversations } from "../../db/schema/index.ts";
import { reserveHostedTrialTurn } from "../../identity/index.ts";
import { prepareStep as routerPrepareStep, withStepNudge } from "../../llm/index.ts";
import { logger } from "../../logging/index.ts";
import { zodToJsonSchema7 } from "../../mcp/json-schema.ts";
import { readMemoryUsage, timePhaseAsync } from "../../observability/runtime-telemetry.ts";
import { DEVICE_TOOL_NAMES } from "../core/device-tools/catalog.ts";
import { hasBoundSavedWorkflowTarget, hasPersistedWorkflow, toMegabytes } from "../core/loop.ts";
import { elideWithinTurnToolOutputs } from "../tool-output-elision.ts";
import {
  applyExecutionToolGate,
  collectSyntheticWorkflowSlugs,
  NAMED_PALETTE_TOOLS,
} from "../tools/authoring-palette.ts";
import {
  intakeReviewInProgress,
  removeIntakeReviewTools,
} from "../tools/sdk-wrap/intake-review-guard.ts";
import { wrapTools } from "../tools/sdk-wrap.ts";
import { assertConversationTurn } from "../turns.ts";
import { resolveLanguageModel } from "./model-resolver.ts";
import { parseLoadedSkills } from "./skill-recency.ts";
import type { Attempt, TurnEnv, TurnState } from "./types.ts";

export interface StepPreparation {
  stepNumber: number;
  steps: ReadonlyArray<StepResult<ToolSet>>;
  messages: ModelMessage[];
  model: LanguageModel;
}

function fundedRequestUpperBound(
  instructions: unknown,
  messages: unknown,
  tools: ToolSet | undefined,
  schemaSources: Record<string, { inputSchema?: unknown; description?: string }>,
): number {
  const renderedTools = Object.entries(tools ?? {}).map(([name, tool]) => {
    const source = schemaSources[name];
    const schema = source?.inputSchema ?? (tool as { inputSchema?: unknown }).inputSchema;
    if (!schema || typeof schema !== "object")
      throw new Error(`hosted_trial_unbounded_tool_schema:${name}`);
    let inputSchema: Record<string, unknown>;
    try {
      inputSchema = zodToJsonSchema7(schema as never);
    } catch {
      try {
        const schemaWithJson = schema as { toJSONSchema?: () => Record<string, unknown> };
        inputSchema = schemaWithJson.toJSONSchema
          ? schemaWithJson.toJSONSchema()
          : (z.toJSONSchema(schema as z.ZodType, {
              target: "draft-07",
              io: "output",
              unrepresentable: "any",
            }) as Record<string, unknown>);
      } catch {
        throw new Error(`hosted_trial_unbounded_tool_schema:${name}`);
      }
    }
    return {
      name,
      description: source?.description ?? (tool as { description?: string }).description ?? "",
      inputSchema,
    };
  });
  return Buffer.byteLength(
    JSON.stringify({ instructions, messages, tools: renderedTools }),
    "utf8",
  );
}

async function refreshPalette(env: TurnEnv, state: TurnState, attempt: Attempt): Promise<string[]> {
  const { p, ctx } = env;
  const [skillRow] = await p.db
    .select({ loaded_skills: conversations.loaded_skills })
    .from(conversations)
    .where(and(eq(conversations.tenant_id, p.tenant_id), eq(conversations.id, p.conversation_id)))
    .limit(1);
  const nextSkills = [
    ...new Set([
      ...state.paletteSkills,
      ...parseLoadedSkills(skillRow?.loaded_skills).map((entry) => entry.slug),
      ...(attempt.authoringFocusSkill ? [attempt.authoringFocusSkill] : []),
    ]),
  ];
  const intakeItemsNow = intakeReviewInProgress(ctx.getDraft());
  const savedThisTurn =
    !env.executionGate.exposeExecution &&
    env.executionGate.reason === "authoring_no_target" &&
    hasBoundSavedWorkflowTarget(env.workflowIdForTurn, ctx.getDraft());
  if (savedThisTurn) env.executionGate = { exposeExecution: true, reason: "bound_saved_workflow" };
  if (
    nextSkills.length === state.paletteSkills.length &&
    intakeItemsNow === state.paletteIntakeItems &&
    !savedThisTurn
  )
    return [];
  state.paletteIntakeItems = intakeItemsNow;
  const refreshed = await wrapTools(
    ctx,
    env.signals,
    env.events,
    p.db,
    nextSkills,
    env.toolPolicies,
    p.principal ?? null,
  );
  if (removeIntakeReviewTools(refreshed, ctx.getDraft()).length > 0)
    ctx.availableToolNames = new Set(Object.keys(refreshed));
  applyExecutionToolGate(
    refreshed,
    env.executionGate,
    collectSyntheticWorkflowSlugs(Object.keys(refreshed)),
  );
  const unlocked = Object.keys(refreshed).filter((name) => !Object.hasOwn(attempt.turnTools, name));
  Object.assign(env.tools, refreshed);
  Object.assign(attempt.turnTools, refreshed);
  state.paletteSkills = nextSkills;
  return unlocked;
}

async function swapStepModel(
  env: TurnEnv,
  attempt: Attempt,
  stepNumber: number,
  targetModel: string,
  reason: string | null,
): Promise<LanguageModel | undefined> {
  const { p, stepRouterSignals } = env;
  const { modelId } = attempt;
  try {
    const model = await resolveLanguageModel(attempt.provider, targetModel, p.tenant_id, p.db);
    attempt.activeStepModel = targetModel;
    logger.info({
      module: "llm",
      action: "step_router.model_swapped",
      msg: "per-step model upgraded",
      conversation_id: p.conversation_id,
      tenant_id: p.tenant_id,
      step_number: stepNumber,
      from_model: modelId,
      to_model: targetModel,
      stage: stepRouterSignals.stage ?? "idle",
      had_repair: stepRouterSignals.hadRepairThisTurn === true,
      prior_critic_fail: stepRouterSignals.priorCriticFail === true,
      strong_run_intent: stepRouterSignals.strongRunIntent === true,
      reason,
      ...(stepRouterSignals.repairAttribution
        ? {
            repair_tool: stepRouterSignals.repairAttribution.tool,
            ...(stepRouterSignals.repairAttribution.error_kind
              ? { repair_error_kind: stepRouterSignals.repairAttribution.error_kind }
              : {}),
          }
        : {}),
    });
    return model;
  } catch (err) {
    logger.warn({
      module: "llm",
      action: "step_router.resolve_failed",
      msg: "could not resolve upgraded model — sticking with tenant default",
      conversation_id: p.conversation_id,
      tenant_id: p.tenant_id,
      provider: attempt.provider,
      target: targetModel,
      fallback_model: modelId,
      error: err instanceof Error ? err.message : String(err),
    });
    return undefined;
  }
}

export function prepareAttemptStep(
  env: TurnEnv,
  state: TurnState,
  attempt: Attempt,
  step: StepPreparation,
) {
  return timePhaseAsync("converse.prepare_step", async () => {
    const { p, stepRouterSignals } = env;
    const { stepNumber } = step;
    const { modelId } = attempt;
    await assertConversationTurn(env.abort.signal);
    const unlocked = stepNumber > 0 ? await refreshPalette(env, state, attempt) : [];
    attempt.activeStepModel = modelId;
    const m = readMemoryUsage();
    logger.info({
      module: "process",
      action: "step.memory",
      at: "prepare",
      step_number: stepNumber,
      external_mb: toMegabytes(m.external),
      rss_mb: toMegabytes(m.rss),
    });
    const elision = elideWithinTurnToolOutputs(step.messages, {
      baseline_index: attempt.baselineIndex,
    });
    if (elision) {
      logger.info({
        module: "conversation",
        action: "loop.within_turn_elision",
        msg: "stubbed bulky tool outputs from older agentic iterations",
        conversation_id: p.conversation_id,
        tenant_id: p.tenant_id,
        step_number: stepNumber,
        elided_count: elision.elided_count,
        elided_chars: elision.elided_chars,
      });
    }
    const routedMessages = elision ? elision.messages : step.messages;
    const liveStage = state.draft.summary?.stage;
    if (liveStage !== undefined) stepRouterSignals.stage = liveStage;
    stepRouterSignals.hasPersistedWorkflow = hasPersistedWorkflow(
      env.workflowIdForTurn,
      env.executionGate.exposeExecution,
      state.draft,
    );
    const decision = routerPrepareStep({
      stepNumber,
      steps: step.steps,
      messages: routedMessages,
      model: step.model,
      tenantDefaultModelId: modelId,
      provider: attempt.provider,
      toolsByName: attempt.toolsByName,
      paletteToolNames: Object.keys(env.tools),
      stepToolNames: env.forceNoTools ? [] : Object.keys(attempt.turnTools),
      signals: stepRouterSignals,
      turnThinkingEnabled: attempt.thinkingThisTurn,
      forcedTool: env.preferredTool,
    });
    const choice = decision?.toolChoice;
    const forced =
      typeof choice === "object" ? choice.toolName : stepNumber === 0 ? env.preferredTool : null;
    const activeTools = attempt.selectTools(
      attempt.turnTools,
      decision?.activeTools,
      forced,
      env.forceNoTools,
      [...unlocked, ...DEVICE_TOOL_NAMES],
      NAMED_PALETTE_TOOLS,
    );
    env.ctx.stepToolNames = new Set(activeTools ?? Object.keys(attempt.turnTools));
    const result: Record<string, unknown> = elision ? { messages: elision.messages } : {};
    if (activeTools !== undefined) result.activeTools = activeTools;
    if (!decision) {
      await reserveFundedStep(env, attempt, step, result, activeTools);
      return result;
    }
    if (
      !attempt.funded_trial &&
      !env.route.targets &&
      decision.modelId &&
      decision.modelId !== modelId
    ) {
      const swapped = await swapStepModel(
        env,
        attempt,
        stepNumber,
        decision.modelId,
        decision.reason ?? null,
      );
      if (swapped !== undefined) result.model = swapped;
    }
    const nudged = withStepNudge(attempt.systemMessages, decision.system);
    if (nudged) result.instructions = nudged;
    if (!env.forceNoTools && decision.toolChoice !== undefined)
      result.toolChoice = decision.toolChoice;
    if (activeTools !== undefined) {
      logger.debug({
        module: "llm",
        action: "step_router.tools_narrowed",
        msg: "per-step tool palette restricted by stage",
        conversation_id: p.conversation_id,
        step_number: stepNumber,
        stage: stepRouterSignals.stage ?? "idle",
        active_tool_count: activeTools.length,
        full_tool_count: Object.keys(attempt.toolsByName).length,
      });
    }
    if (decision.reason) {
      logger.debug({
        module: "llm",
        action: "step_router.decision",
        msg: "step router emitted a non-default decision",
        conversation_id: p.conversation_id,
        step_number: stepNumber,
        target_model: decision.modelId ?? modelId,
        reason: decision.reason,
      });
    }
    await reserveFundedStep(env, attempt, step, result, activeTools);
    return result;
  });
}

async function reserveFundedStep(
  env: TurnEnv,
  attempt: Attempt,
  step: StepPreparation,
  result: Record<string, unknown>,
  activeTools: string[] | undefined,
): Promise<void> {
  if (!attempt.funded_trial) return;
  const trial = env.trial;
  if (!trial) throw new Error("hosted trial route was disabled during a turn");
  const selected = activeTools
    ? Object.fromEntries(
        activeTools.flatMap((name) => {
          const tool = attempt.turnTools[name];
          return tool ? [[name, tool]] : [];
        }),
      )
    : attempt.turnTools;
  const inputUpperBound = fundedRequestUpperBound(
    result.instructions ?? attempt.systemMessages,
    result.messages ?? step.messages,
    selected,
    attempt.toolsByName,
  );
  if (inputUpperBound > trial.max_input_tokens)
    throw new Error("hosted_trial_prompt_exceeds_the_configured_input_limit");
  const idempotency_key = `${env.p.conversation_id}:${env.currentTurn}:${step.stepNumber}`;
  const reserved = await reserveHostedTrialTurn(env.p.db, {
    tenant_id: env.p.tenant_id,
    idempotency_key,
    max_cost_eur: trial.max_cost_eur,
    consumes_message: step.stepNumber === 0,
  });
  if (!reserved.ok) throw new Error(`hosted_trial_${reserved.code}`);
  if (reserved.replay) throw new Error("hosted_trial_replay_requires_the_persisted_response");
  attempt.trial_reservation_keys.push(idempotency_key);
}
