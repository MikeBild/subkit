import type { StepResult, ToolSet } from "ai";
import { commitHostedTrialTurn } from "../../identity/index.ts";
import { actorFields, recordUsage } from "../../llm/accounting/index.ts";
import { costOfConnectionCalls, hostsOpenedInTurn, isNoSuchTool } from "../../llm/index.ts";
import { runOutputGuard } from "../../llm/output-guard/index.ts";
import { log, logger } from "../../logging/index.ts";
import { recordLlmTokens } from "../../observability/instrumentation.ts";
import { readMemoryUsage, timePhaseAsync } from "../../observability/runtime-telemetry.ts";
import { now } from "../../utils/clock.ts";
import { outputGuardContext, toMegabytes } from "../core/loop.ts";
import { setElicitationParentMessage } from "../elicitations.ts";
import {
  appendMessage,
  insertToolCall,
  setToolCallParentMessage,
  updateMessageContent,
  updateToolCallOutput,
} from "../persistence/index.ts";
import { ensureAssistantMessageAnchor } from "../tools/sdk-wrap/invoke/start.ts";
import { rejectedCallOutput, storableToolName } from "../tools/sdk-wrap/rejected-call.ts";
import { answeringModelLabel } from "./model-resolver.ts";
import type { Attempt, TurnEnv, TurnState } from "./types.ts";
import { readStepUsage, stepPromptTokens, stepTotalTokens } from "./usage.ts";

async function logStepMemory(): Promise<void> {
  const m = readMemoryUsage();
  const external_mb = toMegabytes(m.external);
  let heap_top: Array<[string, number]> | undefined;
  let heap_size_mb: number | undefined;
  if (external_mb > 768) {
    try {
      const { heapStats } = await import("bun:jsc");
      const h = heapStats();
      heap_size_mb = toMegabytes(h.heapSize);
      heap_top = Object.entries(h.objectTypeCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8) as Array<[string, number]>;
    } catch {}
  }
  logger.info({
    module: "process",
    action: "step.memory",
    at: "finish",
    external_mb,
    rss_mb: toMegabytes(m.rss),
    ...(heap_size_mb !== undefined ? { heap_size_mb } : {}),
    ...(heap_top ? { heap_top } : {}),
  });
}

async function recordStepUsage(
  env: TurnEnv,
  state: TurnState,
  attempt: Attempt,
  step: StepResult<ToolSet>,
): Promise<void> {
  const { p } = env;
  const u = readStepUsage(step);
  state.promptTokensLastCall = stepPromptTokens(u);
  state.turnTokensTotal += stepTotalTokens(u);
  state.turnInputTokens += u.inputTokens;
  state.turnCacheReadTokens += u.cacheReadTokens;
  state.turnCacheCreationTokens += u.cacheCreationTokens;
  state.turnCacheReported ||= u.cacheReported;
  const stepEndedAt = now();
  const latency_ms = Math.max(0, stepEndedAt - attempt.lastStepEnd);
  attempt.lastStepEnd = stepEndedAt;
  await recordUsage(
    {
      tenant_id: p.tenant_id,
      flow: "converse",
      model: attempt.activeStepModel,
      connection_id: attempt.connection_id,
      connection_cost: costOfConnectionCalls(attempt.quote, [
        {
          prompt_tokens: step.usage.inputTokens,
          completion_tokens: step.usage.outputTokens,
          cache_read_tokens: u.cacheReadTokens,
          cache_creation_tokens: u.cacheCreationTokens,
        },
      ]),
      prompt_tokens: u.inputTokens,
      completion_tokens: u.outputTokens,
      cache_read_tokens: u.cacheReadTokens,
      cache_creation_tokens: u.cacheCreationTokens,
      cache_reported: u.cacheReported,
      latency_ms,
      result: "success",
      conversation_id: p.conversation_id,
      ...actorFields(p.principal),
    },
    p.db,
  );
  recordLlmTokens({
    tenant_id: p.tenant_id,
    model: attempt.activeStepModel,
    flow: "converse",
    prompt_tokens: u.inputTokens,
    completion_tokens: u.outputTokens,
  });
}

async function persistAssistantStep(
  env: TurnEnv,
  attempt: Attempt,
  text: string,
  hasText: boolean,
): Promise<void> {
  const { p, signals } = env;
  const guarded = hasText
    ? runOutputGuard(
        text,
        outputGuardContext(env.engineUrl, p.runtime_context?.tenant_slug, [
          ...attempt.namedHosts,
          ...hostsOpenedInTurn(env.events),
        ]),
      )
    : { text: "", violations: [] };
  const assistantContent = {
    text: hasText ? guarded.text : "",
    ...(guarded.violations.length > 0
      ? {
          _violations: guarded.violations.map((v) => ({
            kind: v.kind,
            message: v.message,
          })),
        }
      : {}),
  };
  const model = answeringModelLabel(attempt.provider, attempt.activeStepModel);
  const assistantMessageId =
    signals.assistantMessageId ??
    (await appendMessage(p.db, p.tenant_id, p.conversation_id, "assistant", assistantContent, {
      model,
    }));
  if (signals.assistantMessageId) {
    await updateMessageContent(p.db, assistantMessageId, assistantContent, { model });
  }
  await setToolCallParentMessage(p.db, signals.pendingChildToolCallIds, assistantMessageId);
  await setElicitationParentMessage(p.db, signals.pendingChildElicitationIds, assistantMessageId);
  signals.pendingChildToolCallIds = [];
  signals.pendingChildElicitationIds = [];
  signals.assistantMessageId = null;
  signals.lastAssistantMessageId = assistantMessageId;
  if (hasText) {
    signals.lastAssistantText = guarded.text;
  }
  env.events.push({
    type: "message",
    role: "assistant",
    content: assistantContent,
    id: assistantMessageId,
    parent_message_id: assistantMessageId,
  });
}

async function recordRejectedCalls(
  env: TurnEnv,
  calls: StepResult<ToolSet>["toolCalls"],
): Promise<void> {
  const { p, ctx, signals, events } = env;
  for (const rejected of calls) {
    if (!rejected.invalid || rejected.providerExecuted) continue;
    const tool = storableToolName(rejected.toolName);
    const output = rejectedCallOutput(
      tool,
      isNoSuchTool(rejected.error) ? "not_offered" : "input_rejected",
    );
    const parent_message_id = await ensureAssistantMessageAnchor({ ctx, signals, db: p.db });
    const call_id = await insertToolCall(p.db, {
      tenant_id: p.tenant_id,
      conversation_id: p.conversation_id,
      parent_message_id,
      tool,
      input: {},
      approval_required: false,
    });
    await updateToolCallOutput(p.db, call_id, output, "error");
    signals.pendingChildToolCallIds.push(call_id);
    events.push(
      { type: "tool_call_start", call_id, tool, input_partial: {}, parent_message_id },
      { type: "tool_call_end", call_id, input: {}, parent_message_id },
      { type: "tool_result", call_id, tool, output, parent_message_id },
    );
    log.conversation.tool.failed({
      conversation_id: p.conversation_id,
      tool,
      error_code: output.error_code,
    });
  }
}

export function finishAttemptStep(
  env: TurnEnv,
  state: TurnState,
  attempt: Attempt,
  step: StepResult<ToolSet>,
) {
  return timePhaseAsync("converse.on_step_finish", async () => {
    const { p } = env;
    await logStepMemory();
    await recordStepUsage(env, state, attempt, step);
    await recordRejectedCalls(env, step.toolCalls);
    const hasText = typeof step.text === "string" && step.text.trim().length > 0;
    state.lastStepHadText = hasText;
    const hasPendingChildren =
      env.signals.pendingChildToolCallIds.length > 0 ||
      env.signals.pendingChildElicitationIds.length > 0;
    if (hasText || hasPendingChildren) await persistAssistantStep(env, attempt, step.text, hasText);
    const messageReservation = attempt.funded_trial ? attempt.trial_reservation_keys[0] : undefined;
    if (hasText && messageReservation) {
      await commitHostedTrialTurn(p.db, {
        tenant_id: p.tenant_id,
        idempotency_key: messageReservation,
      });
    }
  });
}
