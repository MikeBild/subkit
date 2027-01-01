import type { ModelMessage } from "ai";
import { actorFields, LlmContextTooLarge, type ModelRouteTarget } from "../../llm/index.ts";
import {
  classifyProviderError,
  shouldFallBack,
  toLlmProviderError,
  usageResultOf,
} from "../../llm/provider-errors.ts";
import { logger } from "../../logging/index.ts";
import { isExpectedCancellation } from "../abort.ts";
import { fallbackRetryActivity } from "../retry-activity.ts";
import { isTransientTurnFailure, LlmTimeoutError, providerFailureNotice } from "../turn-failure.ts";
import { runAttempt } from "./attempt.ts";
import { resolveConversationAttemptRoutes } from "./attempt-route.ts";
import { appendSyntheticAssistant, recordFailedUsage, replyLocale } from "./shared.ts";
import type { TurnBase, TurnEnv, TurnState } from "./types.ts";

async function announceProviderFailure(env: TurnEnv, err: unknown): Promise<void> {
  const { p, signals } = env;
  if (signals.lastAssistantText || env.abort.signal.aborted) return;
  if (p.outage_retried && isTransientTurnFailure(err)) return;
  const text = providerFailureNotice(err, await replyLocale(p, env.ingestedUserMessage));
  if (!text) return;
  try {
    await appendSyntheticAssistant(p, env.events, signals, text, "provider_failure_notice");
  } catch (noticeErr) {
    logger.warn({
      module: "conversation",
      action: "loop.provider_failure_notice_failed",
      conversation_id: p.conversation_id,
      error: noticeErr instanceof Error ? noticeErr.message : String(noticeErr),
    });
  }
}

function typedProviderError(err: unknown) {
  return classifyProviderError(err) === "other" || err instanceof LlmTimeoutError
    ? null
    : toLlmProviderError(err);
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export async function runTurnAttempts(
  base: TurnBase,
  state: TurnState,
  prepare: (target: ModelRouteTarget) => Promise<{ env: TurnEnv; messages: ModelMessage[] }>,
  options: { require_tools?: boolean } = {},
): Promise<TurnEnv> {
  const { p, route, seedModel } = base;
  const attempts = resolveConversationAttemptRoutes(route, seedModel, options);
  for (const [index, target] of attempts.entries()) {
    let prepared: Awaited<ReturnType<typeof prepare>>;
    try {
      prepared = await prepare(target);
    } catch (error) {
      logger.warn({
        module: "llm",
        action: "converse.prepare_failed",
        conversation_id: p.conversation_id,
        model: target.model,
        kind: classifyProviderError(error),
        error: errorMessage(error),
      });
      if (!(error instanceof LlmContextTooLarge) || !attempts[index + 1]) throw error;
      base.events.push(fallbackRetryActivity(index + 1, attempts.length - 1));
      continue;
    }
    const { env, messages } = prepared;
    const start = env.events.length;
    try {
      await runAttempt(env, state, target, messages);
      return env;
    } catch (error) {
      if (isExpectedCancellation(error, env.abort.signal)) {
        state.cancelled = true;
        return env;
      }
      const providerErr = typedProviderError(error);
      const msg = errorMessage(error);
      logger.warn({
        module: "llm",
        action: "converse.failed",
        conversation_id: p.conversation_id,
        model: target.model,
        connection_id: target.connection_id,
        kind: classifyProviderError(error),
        error: msg,
      });
      await recordFailedUsage(p, actorFields(p.principal), {
        model: target.model,
        connection_id: target.connection_id,
        prompt_tokens: env.estimatedPromptTokens,
        result: usageResultOf(error),
        error: msg,
      });
      const next = attempts[index + 1];
      const outputStarted = env.events
        .slice(start)
        .some((event) => event.type !== "activity" || event.phase === "tool");
      if (
        !next ||
        !providerErr ||
        outputStarted ||
        !shouldFallBack(
          error,
          target.connection_id ?? target.provider,
          next.connection_id ?? next.provider,
        )
      ) {
        await announceProviderFailure(env, providerErr ?? error);
        throw providerErr ?? error;
      }
      logger.warn({
        module: "llm",
        action: "fallback.triggered",
        flow: "converse",
        conversation_id: p.conversation_id,
        primary: target.model,
        fallback: next.model,
        kind: providerErr.kind,
      });
      env.events.push(fallbackRetryActivity(index + 1, attempts.length - 1));
    }
  }
  throw new Error("The conversation has no model route.");
}
