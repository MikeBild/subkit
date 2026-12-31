import { AI_SETUP_COCKPIT_PATH } from "@shared/ai-setup.ts";
import { PROVIDER_FAILURE_NOTICES } from "@shared/i18n/provider-failure-notices.ts";
import {
  HostedResourceCountError,
  HostedStorageQuotaError,
  hostedQuotaError,
} from "../db/hosted-quota-errors.ts";
import { LlmError, LlmProviderError } from "../llm/errors.ts";
import {
  isRefusedProviderRequest,
  isToolSchemaError,
  isTransientProviderError,
  toLlmProviderError,
} from "../llm/provider-errors.ts";
import { isProviderCallError } from "../llm/runtime/sdk-errors.ts";
import { isDatabaseQueryError } from "../logging/index.ts";
import { now } from "../utils/clock.ts";
import { resolvePublicBaseUrl } from "./tools/usage-guidance.ts";
import { ConversationTurnInProgressError } from "./turns.ts";

export type TurnFailureCode =
  | "ai_access_missing"
  | "llm_tool_schema_invalid"
  | "hosted_storage_quota_exhausted"
  | "hosted_resource_count_exhausted"
  | "llm_provider_limited"
  | "llm_provider_quota_exhausted"
  | "llm_provider_unavailable"
  | "llm_key_rejected"
  | "llm_context_too_large"
  | "llm_spend_limit_reached"
  | "llm_timeout"
  | "conversation_turn_in_progress"
  | "worker_expired"
  | "internal";

export type TimeoutPhase = "total" | "first_chunk" | "step" | "chunk";

export interface TurnFailure {
  code: TurnFailureCode;
  message: string;
  at: string;
  kind?: LlmProviderError["kind"] | "request_refused";
  retry_at?: string;
  timeout?: { phase: TimeoutPhase; timeout_ms: number | null };
}

function timeoutMessage(phase: TimeoutPhase, timeout_ms: number): string {
  const seconds = Math.ceil(timeout_ms / 1000);
  return phase === "chunk"
    ? `The model stopped responding for ${seconds} s`
    : `Timed out after ${seconds} s`;
}

export class LlmTimeoutError extends Error {
  override readonly name = "TimeoutError";
  readonly phase: TimeoutPhase;
  readonly timeout_ms: number;

  constructor(phase: TimeoutPhase, timeout_ms: number, options?: { cause?: unknown }) {
    super(timeoutMessage(phase, timeout_ms), options);
    this.phase = phase;
    this.timeout_ms = timeout_ms;
  }
}

export function timeoutPhaseOf(error: unknown): TimeoutPhase | null {
  if (error instanceof LlmTimeoutError) return error.phase;
  if (!(error instanceof Error) || error.name !== "TimeoutError") return null;
  if (error.message.startsWith("Step ")) return "step";
  if (error.message.startsWith("First chunk ")) return "first_chunk";
  if (error.message.startsWith("Chunk ")) return "chunk";
  return "total";
}

const SDK_TIMEOUT_MS_RE = /timeout of (\d+)ms exceeded/;

export function timeoutBudgetOf(error: unknown): number | null {
  if (error instanceof LlmTimeoutError) return error.timeout_ms;
  const match = error instanceof Error ? SDK_TIMEOUT_MS_RE.exec(error.message) : null;
  return match?.[1] ? Number(match[1]) : null;
}

function retryAtOf(details: Record<string, unknown> | undefined, at: string): unknown {
  if (details?.retry_at !== undefined) return details.retry_at;
  const seconds = details?.retry_after_seconds;
  return typeof seconds === "number" && Number.isFinite(seconds)
    ? new Date(Date.parse(at) + seconds * 1000).toISOString()
    : undefined;
}

function providerFailure(error: LlmProviderError, at: string): TurnFailure {
  const retryAt = retryAtOf(error.details, at);
  const code: TurnFailureCode =
    error.kind === "context_length_exceeded"
      ? "llm_context_too_large"
      : error.kind === "key_rejected"
        ? "llm_key_rejected"
        : error.kind === "quota_exhausted"
          ? "llm_provider_quota_exhausted"
          : error.kind === "rate_limit"
            ? "llm_provider_limited"
            : "llm_provider_unavailable";
  return {
    code,
    message: error.message,
    at,
    kind:
      error.kind === "other" && isRefusedProviderRequest(error) ? "request_refused" : error.kind,
    ...(typeof retryAt === "string" ? { retry_at: retryAt } : {}),
  };
}

export function workerExpiredTurnFailure(at: Date = new Date(now())): TurnFailure {
  return {
    code: "worker_expired",
    message: "The background worker stopped before the turn finished.",
    at: at.toISOString(),
  };
}

export function describeTurnFailure(error: unknown, now: Date = new Date()): TurnFailure {
  const at = now.toISOString();
  if (error instanceof ConversationTurnInProgressError)
    return { code: error.code, message: error.message, at };
  const quota = hostedQuotaError(error);
  if (quota instanceof HostedStorageQuotaError || quota instanceof HostedResourceCountError)
    return { code: quota.code, message: quota.message, at };
  const seen = new Set<unknown>();
  let cause: unknown = error;
  while (cause && typeof cause === "object" && !seen.has(cause)) {
    seen.add(cause);
    if (isDatabaseQueryError(cause))
      return { code: "internal", message: "The conversation could not be saved.", at };
    cause = (cause as { cause?: unknown }).cause;
  }
  if (isToolSchemaError(error))
    return {
      code: "llm_tool_schema_invalid",
      message:
        "A tool input schema is incompatible with the AI provider. Repair the tool schema or omit its model alias; the provider is reachable.",
      at,
    };
  const providerErr =
    error instanceof LlmProviderError
      ? error
      : isProviderCallError(error)
        ? toLlmProviderError(error)
        : null;
  if (providerErr) return providerFailure(providerErr, at);
  const phase = timeoutPhaseOf(error);
  if (phase) {
    const timeout_ms = timeoutBudgetOf(error);
    return {
      code: "llm_timeout",
      message:
        timeout_ms !== null
          ? timeoutMessage(phase, timeout_ms)
          : phase === "chunk"
            ? "The model stopped responding"
            : "Timed out",
      at,
      timeout: { phase, timeout_ms },
    };
  }
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (
    error instanceof LlmError &&
    (error.code === "llm_context_too_large" || error.code === "ai_access_missing")
  )
    return { code: error.code, message, at };
  if (error instanceof LlmError && error.code === "llm_spend_limit_reached") {
    return { code: "llm_spend_limit_reached", message, at };
  }
  return { code: "internal", message: message || "internal_error", at };
}

export function isTransientTurnFailure(error: unknown): boolean {
  const failure = describeTurnFailure(error);
  if (failure.code === "llm_timeout") return failure.timeout?.phase !== "total";
  return failure.code === "llm_provider_unavailable" && isTransientProviderError(error);
}

const MODEL_UNAVAILABLE_RE =
  /model_not_found|no such (?:language)?model|unknown model|invalid model|model\b[^\n]{0,160}?\b(?:does not exist|not found|is not supported|do(?:es)? not have access)/i;

export function providerFailureNotice(
  error: unknown,
  locale: "de" | "en",
  baseUrl: string | null = resolvePublicBaseUrl(),
): string | null {
  const notice = providerFailureText(error, locale);
  if (!notice || !baseUrl) return notice;
  return `${notice} ${baseUrl}${AI_SETUP_COCKPIT_PATH}`;
}

function providerFailureText(error: unknown, locale: "de" | "en"): string | null {
  const failure = describeTurnFailure(error);
  if (failure.code === "ai_access_missing") return PROVIDER_FAILURE_NOTICES.access[locale];
  if (failure.code === "llm_key_rejected") return PROVIDER_FAILURE_NOTICES.key[locale];
  if (failure.kind === "model_unsupported") return PROVIDER_FAILURE_NOTICES.unsupported[locale];
  const message = error instanceof Error ? error.message : String(error ?? "");
  const status = (error as { statusCode?: unknown } | null)?.statusCode;
  const modelUnavailable = MODEL_UNAVAILABLE_RE.test(message) || status === 404;
  if (failure.code === "llm_provider_unavailable")
    return PROVIDER_FAILURE_NOTICES[
      modelUnavailable ? "model" : failure.kind === "request_refused" ? "refused" : "provider"
    ][locale];
  if (failure.code === "internal" && modelUnavailable)
    return PROVIDER_FAILURE_NOTICES.model[locale];
  return null;
}

export function turnFailureFramePayload(failure: TurnFailure): {
  code: string;
  message: string;
  details?: Record<string, unknown>;
} {
  const details = {
    ...(failure.kind ? { kind: failure.kind } : {}),
    ...(failure.retry_at ? { retry_at: failure.retry_at } : {}),
    ...(failure.timeout
      ? {
          phase: failure.timeout.phase,
          ...(failure.timeout.timeout_ms !== null
            ? { timeout_ms: failure.timeout.timeout_ms }
            : {}),
        }
      : {}),
  };
  return {
    code: failure.code,
    message: failure.message,
    ...(Object.keys(details).length > 0 ? { details } : {}),
  };
}
