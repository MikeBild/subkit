import { type ModelMessage, stepCountIs, streamText, type ToolSet } from "ai";
import { getConfig } from "../../config/index.ts";
import { refundHostedTrialTurn } from "../../identity/index.ts";
import { actorFields } from "../../llm/accounting/index.ts";
import {
  answerUnoffered,
  createToolSelection,
  hostsNamedInHistory,
  isLocalModelServer,
  loadConnectionLanguageModel,
  type ModelRouteTarget,
} from "../../llm/index.ts";
import { isReasoningModel } from "../../llm/runtime/ai-sdk-model.ts";
import {
  type CacheBlocks,
  openaiPromptCacheBreakpointSupported,
  promptCacheKeyFor,
  promptCacheSupported,
  splitPromptIntoBlocks,
  stablePrefixHash,
  toolPaletteHash,
  toSystemMessages,
  withHistoryCacheBreakpoint,
} from "../../llm/runtime/cache-blocks.ts";
import {
  anthropicWebSearchApplies,
  buildAnthropicWebSearchTool,
  nativeWebSearchSetting,
} from "../../llm/runtime/model-init.ts";
import { repairToolCall as repairToolCallHandler } from "../../llm/runtime/repair-tool-call.ts";
import { PROVIDER_RESPONSE_TIMEOUT_MS } from "../../llm/runtime/response-timeout.ts";
import { supportsExtendedThinking } from "../../llm/runtime/step-router.ts";
import {
  readReasoningEffortSetting,
  resolveTurnReasoning,
} from "../../llm/runtime/thinking-policy.ts";
import { logger } from "../../logging/index.ts";
import {
  recordConversationRepair,
  recordConversationStep,
  recordLlmStepTimeout,
} from "../../observability/instrumentation.ts";
import { timePhase } from "../../observability/runtime-telemetry.ts";
import {
  enrichActiveSpan,
  isTracingActive,
  toolSpanAttributes,
} from "../../observability/tracing.ts";
import { now } from "../../utils/clock.ts";
import { resolveWorkflowByIdOrSlug } from "../../workflows/index.ts";
import { abortTimeout, isLateStage, repairAttribution, turnBudgetMs } from "../core/loop.ts";
import { turnToolChoice } from "../intent-detector.ts";
import { modelUnchecked, withNamedConnectionTrust } from "../model-trust.ts";
import { type ConversationTool, listTools } from "../tools/index.ts";
import { taskRunAllowsWebSearch, taskRunMarkerOf } from "../tools/sdk-wrap/task-run-guard.ts";
import { taskToolsRefusedInRun } from "../tools/sdk-wrap.ts";
import { LlmTimeoutError, timeoutPhaseOf } from "../turn-failure.ts";
import { assertConversationTurn } from "../turns.ts";
import { authoringFocusRepair, authoringFocusSkill } from "./authoring-focus-repair.ts";
import { MAX_REPAIRS_PER_TURN, resolveLanguageModel } from "./model-resolver.ts";
import { finishAttemptStep } from "./step-finish.ts";
import { prepareAttemptStep } from "./step-prepare.ts";
import { consumeAttemptStream } from "./stream.ts";
import type { Attempt, ModelRoute, TurnEnv, TurnState } from "./types.ts";

export const CONVERSE_FIRST_CHUNK_TIMEOUT_MS = PROVIDER_RESPONSE_TIMEOUT_MS;
export const CONVERSE_CHUNK_TIMEOUT_MS = 180_000;
export const CONVERSE_LOCAL_CHUNK_TIMEOUT_MS = 30 * 60_000;

const FUNDED_INITIAL_TOOLS = new Set([
  "ask_user_choice",
  "ask_user_confirm",
  "ask_user_form",
  "ask_user_multi",
  "ask_user_text",
  "cannot_help",
  "inspect_playbook",
  "update_playbook",
  "open_workflow_draft",
  "inspect_workflow_draft",
  "author_workflow",
  "edit_workflow_patch",
  "validate_draft",
  "search_knowledge",
  "preview_attachment",
]);

function fundedInitialTools(tools: ToolSet): ToolSet {
  return Object.fromEntries(
    Object.entries(tools).filter(([name]) => FUNDED_INITIAL_TOOLS.has(name)),
  );
}

let firstChunkTimeoutMsOverride: number | null = null;
export function _setConverseFirstChunkTimeoutMsForTests(ms: number | null): void {
  firstChunkTimeoutMsOverride = ms;
}

let chunkTimeoutMsOverride: number | null = null;
export function _setConverseChunkTimeoutMsForTests(ms: number | null): void {
  chunkTimeoutMsOverride = ms;
}

function resolveThinking(
  env: TurnEnv,
  state: TurnState,
  attempt: Attempt,
  cacheSupported: boolean,
) {
  const { p } = env;
  const { provider, modelId } = attempt;
  const turnStageReadOnly = false;
  const thinkingDecision = resolveTurnReasoning({
    setting: readReasoningEffortSetting(p.tenant_id),
    lateStage: isLateStage(state.draft.summary?.stage),
    supportsThinking: supportsExtendedThinking(provider, modelId),
    supportsReasoningEffort: provider === "openai" && isReasoningModel(modelId),
    forcesTool: env.preferredTool != null,
  });
  logger.debug({
    module: "llm",
    action: "turn.provider_options",
    msg: "resolved per-turn provider gates",
    conversation_id: p.conversation_id,
    tenant_id: p.tenant_id,
    provider,
    model: modelId,
    stage: state.draft.summary?.stage ?? "idle",
    parallel_tools_enabled: turnStageReadOnly,
    extended_thinking_enabled: thinkingDecision.enabled,
    reasoning_effort: thinkingDecision.effort,
    reasoning_source: thinkingDecision.source,
    thinking_suppressed_by_forced_tool: thinkingDecision.suppressedByForcedTool,
    cache_supported: cacheSupported,
  });
  return { thinkingDecision, turnStageReadOnly };
}

function onAttemptAbort(env: TurnEnv, attempt: Attempt, event: unknown): void {
  if (env.abort.signal.aborted || attempt.timeoutError) return;
  const reason = (event as { reason?: unknown }).reason;
  const { phase, timeoutMs } = abortTimeout({
    reportedPhase: timeoutPhaseOf(reason),
    elapsedMs: now() - attempt.streamStartedAt,
    turnBudgetMs: attempt.turnBudgetMs,
    firstChunkMs: attempt.firstChunkTimeoutMs,
    chunkMs: attempt.chunkTimeoutMs,
  });
  attempt.timeoutError = new LlmTimeoutError(phase, timeoutMs, { cause: reason });
  recordLlmStepTimeout({ phase });
  logger.warn({
    module: "llm",
    action: "converse.timeout",
    msg: "stream aborted by the typed SDK timeout",
    conversation_id: env.p.conversation_id,
    tenant_id: env.p.tenant_id,
    provider: attempt.provider,
    model: attempt.modelId,
    phase,
    timeout_ms: timeoutMs,
    elapsed_ms: Math.round(now() - attempt.streamStartedAt),
  });
}

function attemptProviderOptions(
  env: TurnEnv,
  provider: ModelRoute["provider"],
  cacheSupported: boolean,
  turnStageReadOnly: boolean,
): Pick<Parameters<typeof streamText>[0], "providerOptions"> {
  if (cacheSupported)
    return { providerOptions: { anthropic: { disableParallelToolUse: !turnStageReadOnly } } };
  if (provider === "openai")
    return {
      providerOptions: {
        openai: { promptCacheKey: promptCacheKeyFor(env.p.tenant_id, env.p.conversation_id) },
      },
    };
  return {};
}

function cacheBreakpointsOf(cacheSupported: boolean, openaiBreakpoint: boolean): string[] {
  if (cacheSupported) return ["system", "history"];
  return openaiBreakpoint ? ["system"] : [];
}

function logPromptPrefix(
  env: TurnEnv,
  attempt: Attempt,
  cacheBlocks: CacheBlocks,
  cacheSupported: boolean,
  openaiBreakpoint: boolean,
): void {
  const toolNames = Object.keys(attempt.turnTools);
  logger.info({
    module: "llm",
    action: "converse.prompt_prefix",
    msg: "prompt prefix sent to the provider",
    conversation_id: env.p.conversation_id,
    tenant_id: env.p.tenant_id,
    provider: attempt.provider,
    model: attempt.modelId,
    stable_prefix_hash: stablePrefixHash(cacheBlocks),
    stable_tokens: cacheBlocks.token_counts.stable,
    volatile_tokens: cacheBlocks.token_counts.volatile,
    tool_palette_hash: toolPaletteHash(toolNames),
    tool_count: toolNames.length,
    cache_breakpoints: cacheBreakpointsOf(cacheSupported, openaiBreakpoint),
    prompt_cache_key: !cacheSupported && attempt.provider === "openai",
  });
}

export async function runAttempt(
  env: TurnEnv,
  state: TurnState,
  target: ModelRouteTarget,
  prebuiltMessages: ModelMessage[],
): Promise<void> {
  const { p } = env;
  await assertConversationTurn(env.abort.signal);
  if (target.funded_trial && !env.trial)
    throw new Error("hosted trial route was disabled during a turn");
  if (target.connection_id) {
    const connection = await loadConnectionLanguageModel(
      p.db,
      p.tenant_id,
      target.connection_id,
      target.model,
    );
    return withNamedConnectionTrust(p.tenant_id, connection.kind, connection.baseUrl, async () => {
      await streamAttempt(
        env,
        state,
        target,
        connection.model,
        prebuiltMessages,
        !connection.baseUrl && connection.kind === "anthropic",
        isLocalModelServer(connection.kind, connection.baseUrl),
        connection.quote,
      );
      recordModelTrust(state, p.tenant_id);
    });
  }
  const model = await resolveLanguageModel(
    target.provider,
    target.model,
    p.tenant_id,
    p.db,
    target.funded_trial ? { funded_trial: env.trial } : {},
  );
  await streamAttempt(
    env,
    state,
    target,
    model,
    prebuiltMessages,
    true,
    !target.funded_trial && isLocalModelServer(null, providerBaseUrl(p.tenant_id, target.provider)),
  );
  recordModelTrust(state, p.tenant_id);
}

function recordModelTrust(state: TurnState, tenant_id: string): void {
  state.modelUnchecked = state.modelUnchecked || modelUnchecked(tenant_id);
}

function providerBaseUrl(tenantId: string, provider: string): string | null {
  const settings: unknown = (getConfig(tenantId).llm.providers as Record<string, unknown>)[
    provider
  ];
  if (!settings || typeof settings !== "object" || !("base_url" in settings)) return null;
  return typeof settings.base_url === "string" && settings.base_url.trim()
    ? settings.base_url
    : null;
}

export function converseChunkTimeoutMs(input: {
  connectionId: string | undefined;
  localServer: boolean;
  overrides: Readonly<Record<string, number>>;
}): number {
  const configured = input.connectionId ? input.overrides[input.connectionId] : undefined;
  if (configured !== undefined) return configured;
  return input.localServer ? CONVERSE_LOCAL_CHUNK_TIMEOUT_MS : CONVERSE_CHUNK_TIMEOUT_MS;
}

async function streamAttempt(
  env: TurnEnv,
  state: TurnState,
  target: ModelRouteTarget,
  resolvedModel: Attempt["resolvedModel"],
  historyMessages: ModelMessage[],
  nativeWebSearch: boolean,
  localServer: boolean,
  quote?: Attempt["quote"],
): Promise<void> {
  const { p, events, stepRouterSignals, textOnly } = env;
  const { model: modelId, provider, connection_id } = target;
  await assertConversationTurn(env.abort.signal);
  const startedAt = now();
  const budgetMs = turnBudgetMs(env.budget);
  const firstChunkTimeoutMs = firstChunkTimeoutMsOverride ?? CONVERSE_FIRST_CHUNK_TIMEOUT_MS;
  const chunkTimeoutMs =
    chunkTimeoutMsOverride ??
    converseChunkTimeoutMs({
      connectionId: connection_id,
      localServer,
      overrides: getConfig(p.tenant_id).llm.chunk_timeout_ms,
    });
  const streamStartedAt = now();
  const cacheSupported = promptCacheSupported(provider, modelId);
  const cacheBlocks = timePhase("converse.split_cache_blocks", () =>
    splitPromptIntoBlocks(env.prompt, "converse"),
  );
  const openaiBreakpoint = openaiPromptCacheBreakpointSupported(provider, modelId);
  const systemMessages = toSystemMessages(cacheBlocks, {
    enabled: cacheSupported,
    ttl: "1h",
    openaiBreakpoint,
  });
  const attemptMessages = withHistoryCacheBreakpoint(historyMessages, {
    enabled: cacheSupported,
    ttl: "1h",
  });
  const fundedTrial = target.funded_trial ? env.trial : null;
  if (target.funded_trial && !fundedTrial)
    throw new Error("hosted trial route was disabled during a turn");
  events.push({ type: "activity", phase: "composing", label: "composing reply" });
  const toolsByName: Record<string, ConversationTool> = {};
  for (const t of listTools()) toolsByName[t.name] = t;
  const attempt: Attempt = {
    selectTools: createToolSelection(),
    modelId,
    connection_id,
    quote,
    provider,
    resolvedModel,
    baselineIndex: attemptMessages.length,
    systemMessages,
    toolsByName,
    thinkingThisTurn: false,
    turnTools: env.tools,
    turnBudgetMs: budgetMs,
    firstChunkTimeoutMs,
    chunkTimeoutMs,
    streamStartedAt,
    lastStepEnd: startedAt,
    activeStepModel: modelId,
    turnRepairCount: 0,
    capturedError: undefined,
    timeoutError: null,
    funded_trial: target.funded_trial === true,
    trial_reservation_keys: [],
    namedHosts: hostsNamedInHistory(historyMessages),
  };
  const { thinkingDecision, turnStageReadOnly } = resolveThinking(
    env,
    state,
    attempt,
    cacheSupported,
  );
  attempt.thinkingThisTurn = thinkingDecision.enabled;
  const webSearchSetting = nativeWebSearchSetting(p.tenant_id);
  const webSearchEnabled =
    !textOnly &&
    !target.funded_trial &&
    nativeWebSearch &&
    taskRunAllowsWebSearch(taskRunMarkerOf(env.ctx)) &&
    anthropicWebSearchApplies(provider, modelId, webSearchSetting);
  const unscopedTurnTools: ToolSet = webSearchEnabled
    ? { ...env.tools, web_search: buildAnthropicWebSearchTool(5) }
    : { ...env.tools };
  const turnTools = target.funded_trial ? fundedInitialTools(unscopedTurnTools) : unscopedTurnTools;
  attempt.turnTools = turnTools;
  logPromptPrefix(env, attempt, cacheBlocks, cacheSupported, openaiBreakpoint);
  const answered = answerUnoffered(
    resolvedModel,
    turnTools,
    textOnly ? {} : taskToolsRefusedInRun(env.ctx, env.signals, events, p.db, env.toolPolicies),
  );
  const result = streamText({
    model: answered.model,
    instructions: systemMessages,
    messages: attemptMessages,
    allowSystemInMessages: true,
    ...(textOnly
      ? {}
      : {
          tools: answered.tools,
          toolOrder: [],
          toolChoice: turnToolChoice(env.preferredTool, env.forceNoTools),
        }),
    reasoning: target.funded_trial ? undefined : thinkingDecision.effort,
    ...(fundedTrial ? { maxOutputTokens: fundedTrial.max_output_tokens } : {}),
    ...attemptProviderOptions(env, provider, cacheSupported, turnStageReadOnly),
    experimental_repairToolCall: ({ toolCall, tools: callTools, error, messages, system }) => {
      if (textOnly || target.funded_trial) return Promise.resolve(null);
      const focusRepair = attempt.authoringFocusSkill
        ? null
        : authoringFocusRepair(toolCall, callTools);
      if (focusRepair) {
        attempt.authoringFocusSkill = authoringFocusSkill(focusRepair);
        logger.info({
          module: "llm",
          action: "repair_tool_call.authoring_focus_opened",
          msg: "model called a locked authoring tool — opening the authoring focus so the next step offers it",
          conversation_id: p.conversation_id,
          tool: toolCall.toolName,
        });
        recordConversationRepair({ kind: "repaired" });
        return Promise.resolve(focusRepair);
      }
      if (attempt.turnRepairCount >= MAX_REPAIRS_PER_TURN) {
        recordConversationRepair({ kind: "capped" });
        logger.warn({
          module: "llm",
          action: "repair_tool_call.capped",
          msg: "per-turn repair cap reached — surfacing failure to the loop",
          conversation_id: p.conversation_id,
          tool: toolCall.toolName,
          cap: MAX_REPAIRS_PER_TURN,
        });
        return Promise.resolve(null);
      }
      attempt.turnRepairCount += 1;
      return repairToolCallHandler({
        toolCall,
        tools: callTools,
        messages,
        system,
        error,
        model: resolvedModel,
        isOtherWorkflow: async (reference) => {
          const named = await resolveWorkflowByIdOrSlug(p.db, p.tenant_id, reference);
          const own = env.ctx.getDraft().workflow?.slug ?? null;
          return named !== null && named.id !== env.workflowIdForTurn && named.slug !== own;
        },
        accounting: {
          tenant_id: p.tenant_id,
          conversation_id: p.conversation_id,
          ...actorFields(p.principal),
          db: p.db,
        },
        onRepair: () => {
          recordConversationRepair({ kind: "repaired" });
          stepRouterSignals.hadRepairThisTurn = true;
          stepRouterSignals.repairAttribution = repairAttribution(toolCall.toolName, error);
        },
      });
    },
    prepareStep: async (step) =>
      textOnly ? {} : answered.prepared(await prepareAttemptStep(env, state, attempt, step)),
    stopWhen: textOnly ? stepCountIs(1) : env.stopWhen,
    maxRetries: target.funded_trial ? 0 : 2,
    abortSignal: env.abort.signal,
    timeout: { totalMs: budgetMs, firstChunkMs: firstChunkTimeoutMs, chunkMs: chunkTimeoutMs },
    onAbort: (event) => onAttemptAbort(env, attempt, event),
    onStepStart: ({ modelId: stepModelId }) => {
      recordConversationStep({ stage: stepRouterSignals.stage ?? "idle", model: stepModelId });
    },
    onToolExecutionEnd: ({ toolExecutionMs }) => {
      enrichActiveSpan(toolSpanAttributes({ duration_ms: toolExecutionMs }));
    },
    runtimeContext: {
      tenant_id: p.tenant_id,
      conversation_id: p.conversation_id,
      provider,
      model: modelId,
    },
    telemetry: {
      isEnabled: true,
      recordInputs: isTracingActive(),
      recordOutputs: isTracingActive(),
      functionId: "converse",
      includeRuntimeContext: {
        tenant_id: true,
        conversation_id: true,
        provider: true,
        model: true,
      },
    },
    onError: ({ error }) => {
      if (!attempt.capturedError) attempt.capturedError = error;
    },
    onStepFinish: (step) => finishAttemptStep(env, state, attempt, step),
  });
  try {
    await consumeAttemptStream(env, attempt, result);
  } catch (error) {
    for (const idempotency_key of attempt.trial_reservation_keys)
      await refundHostedTrialTurn(p.db, { tenant_id: p.tenant_id, idempotency_key });
    throw error;
  }
}
