import type { LlmCallLogEntry, RecordedConnectionCost } from "../llm/index.ts";
import type { SubkitLlmMessage, SubkitLlmUsage } from "../llm/runtime/base-types.ts";
import { assembleSuggestionPrompt, type RecentMessage } from "../llm/runtime/suggestion-prompt.ts";
import { logger } from "../logging/index.ts";
import { recordLlmTokens, recordSuggestNextOutcome } from "../observability/instrumentation.ts";
import { inferReplyLocale, type ReplyLocale } from "./handoff-summary.ts";
import { filterSuggestion } from "./suggest-next-filter.ts";
import { type LoadedSkillHint, type ParsedOffer, parseOffer } from "./suggest-next-offer-parse.ts";

export type { SuggestNextKind, SuggestNextReason } from "@shared/suggest-next-reasons.ts";

import type { SuggestNextKind, SuggestNextReason } from "@shared/suggest-next-reasons.ts";

interface SuggestNextResult {
  suggestion: string | null;
  reason: SuggestNextReason;
  kind: SuggestNextKind | null;
}

export interface SuggestNextModelInvocation {
  system: string;
  messages: SubkitLlmMessage[];
  tenant_id: string;
  conversation_id: string;
}

export interface SuggestNextModelResult {
  text: string | null;
  connection_id?: string | undefined;
  connection_cost?: RecordedConnectionCost | null | undefined;
  usage?: SubkitLlmUsage;
  model?: string;
  latency_ms?: number;
}

export type SuggestNextModelInvoker = (
  call: SuggestNextModelInvocation,
) => Promise<SuggestNextModelResult>;

export type SuggestNextUsageRecorder = (entry: LlmCallLogEntry) => Promise<void>;

type SuggestNextBudgetGuard = () => Promise<boolean> | boolean;

interface SuggestNextParams {
  tenant_id: string;
  conversation_id: string;
  recent_messages: ReadonlyArray<RecentMessage>;
  last_assistant_text: string;
  loaded_skills?: ReadonlyArray<LoadedSkillHint>;
  locale?: ReplyLocale;
  client_suppress?: boolean;
  budget_guard?: SuggestNextBudgetGuard;
  model_invoker?: SuggestNextModelInvoker;
  usage_recorder?: SuggestNextUsageRecorder;
}

const MIN_HISTORY_FOR_MODEL_CALL = 2;

export function suggestionLocale(
  locale: ReplyLocale | undefined,
  recent: ReadonlyArray<RecentMessage>,
): ReplyLocale {
  if (locale) return locale;
  const lastUser = recent.findLast((message) => message.role === "user");
  return inferReplyLocale(lastUser?.text);
}

function endsWithCtaQuestion(text: string): boolean {
  const trimmed = text.trimEnd();
  if (!trimmed.endsWith("?")) return false;
  const lastBoundary = Math.max(
    trimmed.lastIndexOf(". "),
    trimmed.lastIndexOf("\n"),
    trimmed.lastIndexOf("! "),
    trimmed.lastIndexOf("? ", trimmed.length - 2),
  );
  const lastSentence = (lastBoundary >= 0 ? trimmed.slice(lastBoundary + 1) : trimmed).trim();
  if (lastSentence.length === 0) return false;
  if (lastSentence.length > 280) return false;
  return true;
}

export async function suggestNextMessage(params: SuggestNextParams): Promise<SuggestNextResult> {
  if (params.client_suppress === true) {
    emitOutcome(params.tenant_id, "suppressed", null);
    return { suggestion: null, reason: "client-suppress", kind: null };
  }

  if (params.recent_messages.length < MIN_HISTORY_FOR_MODEL_CALL) {
    emitOutcome(params.tenant_id, "suppressed", null);
    return { suggestion: null, reason: "early-conversation", kind: null };
  }

  const locale = suggestionLocale(params.locale, params.recent_messages);
  const offer = parseOffer({
    assistant_text: params.last_assistant_text,
    ...(params.loaded_skills ? { loaded_skills: params.loaded_skills } : {}),
  });
  if (offer && offerFitsLocale(offer, locale)) {
    return finalizeOfferResult(params, offer);
  }

  if (endsWithCtaQuestion(params.last_assistant_text)) {
    logger.info({
      module: "conversations",
      action: "suggest_next.suppressed",
      msg: "next-message suggestion suppressed (assistant ended with CTA question)",
      tenant_id: params.tenant_id,
      conversation_id: params.conversation_id,
      reason: "assistant-cta-question",
    });
    emitOutcome(params.tenant_id, "suppressed", null);
    return { suggestion: null, reason: "filtered", kind: null };
  }

  if (params.budget_guard) {
    let ok = true;
    try {
      ok = await Promise.resolve(params.budget_guard());
    } catch (err) {
      logSuggestError(params, "budget_guard_threw", err);
      emitOutcome(params.tenant_id, "error", null);
      return { suggestion: null, reason: "error", kind: null };
    }
    if (!ok) {
      logger.info({
        module: "conversations",
        action: "suggest_next.suppressed",
        msg: "next-message suggestion suppressed (budget pressure)",
        tenant_id: params.tenant_id,
        conversation_id: params.conversation_id,
        reason: "budget-pressure",
      });
      emitOutcome(params.tenant_id, "budget_pressure", null);
      return { suggestion: null, reason: "budget-pressure", kind: null };
    }
  }

  if (!params.model_invoker) {
    emitOutcome(params.tenant_id, "suppressed", null);
    return { suggestion: null, reason: "empty", kind: null };
  }

  const prompt = assembleSuggestionPrompt({
    recent_messages: params.recent_messages,
    locale,
  });

  let modelResult: SuggestNextModelResult;
  try {
    modelResult = await params.model_invoker({
      system: prompt.system,
      messages: prompt.messages,
      tenant_id: params.tenant_id,
      conversation_id: params.conversation_id,
    });
  } catch (err) {
    logSuggestError(params, "model_invoker_threw", err);
    emitOutcome(params.tenant_id, "error", null);
    return { suggestion: null, reason: "error", kind: null };
  }

  if (modelResult.usage && modelResult.model) {
    recordLlmTokens({
      tenant_id: params.tenant_id,
      model: modelResult.model,
      flow: "suggest_next",
      prompt_tokens: modelResult.usage.input_tokens ?? 0,
      completion_tokens: modelResult.usage.output_tokens ?? 0,
    });
  }
  await recordSuggestUsage(params, modelResult);

  const raw = (modelResult.text ?? "").trim();
  if (raw.length === 0) {
    logger.info({
      module: "conversations",
      action: "suggest_next.generated",
      msg: "next-message suggestion empty",
      tenant_id: params.tenant_id,
      conversation_id: params.conversation_id,
      reason: "empty",
      length: 0,
    });
    emitOutcome(params.tenant_id, "suppressed", null);
    return { suggestion: null, reason: "empty", kind: null };
  }

  const filterReason = filterSuggestion(raw, params.last_assistant_text);
  if (filterReason !== null) {
    logger.info({
      module: "conversations",
      action: "suggest_next.filtered",
      msg: "next-message suggestion filtered",
      tenant_id: params.tenant_id,
      conversation_id: params.conversation_id,
      filter_reason: filterReason,
      length: raw.length,
    });
    emitOutcome(params.tenant_id, "suppressed", null);
    return { suggestion: null, reason: "filtered", kind: null };
  }

  const kind: SuggestNextKind = raw.startsWith("/") ? "slash" : "text";
  logger.info({
    module: "conversations",
    action: "suggest_next.generated",
    msg: "next-message suggestion generated",
    tenant_id: params.tenant_id,
    conversation_id: params.conversation_id,
    reason: "model",
    kind,
    length: raw.length,
  });
  emitOutcome(params.tenant_id, "generated", kind);
  return { suggestion: raw, reason: "model", kind };
}

const suggestUsageEntry = (
  params: SuggestNextParams,
  model: string,
  modelResult: SuggestNextModelResult,
): LlmCallLogEntry => ({
  tenant_id: params.tenant_id,
  flow: "suggest_next",
  model,
  prompt_tokens: modelResult.usage?.input_tokens ?? 0,
  completion_tokens: modelResult.usage?.output_tokens ?? 0,
  cache_read_tokens: modelResult.usage?.cache_read_tokens ?? 0,
  cache_creation_tokens: modelResult.usage?.cache_creation_tokens ?? 0,
  ...(modelResult.usage?.cache_reported !== undefined
    ? { cache_reported: modelResult.usage.cache_reported }
    : {}),
  latency_ms: modelResult.latency_ms ?? 0,
  connection_id: modelResult.connection_id,
  connection_cost: modelResult.connection_cost,
  result: "success",
  conversation_id: params.conversation_id,
  actor_type: "system",
});

async function recordSuggestUsage(
  params: SuggestNextParams,
  modelResult: SuggestNextModelResult,
): Promise<void> {
  if (!params.usage_recorder || !modelResult.model) return;
  try {
    await params.usage_recorder(suggestUsageEntry(params, modelResult.model, modelResult));
  } catch (err) {
    logger.warn({
      module: "conversations",
      action: "suggest_next.usage_record_failed",
      msg: "could not record suggestion llm usage — suggestion unaffected",
      tenant_id: params.tenant_id,
      conversation_id: params.conversation_id,
      model: modelResult.model,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

function offerFitsLocale(offer: ParsedOffer, locale: ReplyLocale): boolean {
  return offer.kind === "slash" || locale === "en";
}

function finalizeOfferResult(params: SuggestNextParams, offer: ParsedOffer): SuggestNextResult {
  const filterReason = filterSuggestion(offer.suggestion);
  if (filterReason !== null) {
    logger.info({
      module: "conversations",
      action: "suggest_next.filtered",
      msg: "next-message suggestion filtered (offer-parse path)",
      tenant_id: params.tenant_id,
      conversation_id: params.conversation_id,
      filter_reason: filterReason,
      length: offer.suggestion.length,
    });
    emitOutcome(params.tenant_id, "suppressed", null);
    return { suggestion: null, reason: "filtered", kind: null };
  }
  logger.info({
    module: "conversations",
    action: "suggest_next.generated",
    msg: "next-message suggestion generated (offer-parse path)",
    tenant_id: params.tenant_id,
    conversation_id: params.conversation_id,
    reason: offer.reason,
    kind: offer.kind,
    length: offer.suggestion.length,
  });
  emitOutcome(params.tenant_id, "generated", offer.kind);
  return {
    suggestion: offer.suggestion,
    reason: offer.reason,
    kind: offer.kind,
  };
}

function emitOutcome(
  tenant_id: string,
  outcome: Parameters<typeof recordSuggestNextOutcome>[0]["outcome"],
  kind: SuggestNextKind | null,
): void {
  recordSuggestNextOutcome({
    tenant_id,
    outcome,
    ...(kind ? { kind } : {}),
  });
}

function logSuggestError(params: SuggestNextParams, action: string, err: unknown): void {
  logger.warn({
    module: "conversations",
    action: `suggest_next.${action}`,
    msg: "next-message suggestion threw — turn unaffected",
    tenant_id: params.tenant_id,
    conversation_id: params.conversation_id,
    error: err instanceof Error ? err.message : String(err),
  });
}
