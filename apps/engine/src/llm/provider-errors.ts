import { retryAfterHeaderMs } from "@shared/backoff.ts";
import { LlmGenerationAborted, LlmProviderError } from "./errors.ts";
import type { SubkitProviderErrorKind } from "./runtime/base-types.ts";
import { isUnsupportedFunctionality } from "./runtime/sdk-errors.ts";

const QUOTA_PATTERNS = [
  "usage limit",
  "usage limits",
  "specified api usage limits",
  "insufficient_quota",
  "quota exceeded",
  "quota exhausted",
  "credit balance",
  "billing hard limit",
  "monthly spend limit",
  "limit reached",
  "exceeded your current quota",
  "insufficient credits",
  "insufficient_credits",
  "purchase credits",
  "free-models-per-day",
] as const;

const KEY_REJECTED_PATTERNS = ["api key not valid", "api_key_invalid"] as const;

const TRANSIENT_QUOTA_PATTERNS = [
  "perminute",
  "per_minute",
  "per minute",
  "per min ",
  "rate limit reached",
  "rate_limit_exceeded",
  "rate_limit_error",
] as const;

const MODEL_NOT_FOUND_PATTERNS = [
  "model_not_found",
  "does not exist",
  "not a valid model",
  "deploymentnotfound",
  "unknown model",
  "no endpoints found",
  "try pulling it first",
  "is not found for api version",
] as const;

const NETWORK_PATTERNS = [
  "overloaded",
  "service unavailable",
  "timeout",
  "econnrefused",
  "etimedout",
  "econnreset",
  "connection was closed",
  "cannot connect to api",
  "fetch failed",
  "rate limit",
  "temporarily unavailable",
  "internal server error",
  "503",
  "500",
  "502",
  "504",
  "529",
  "context_length",
  "too many tokens",
] as const;

const EXHAUSTED_PATTERNS = [
  "context_length",
  "too many tokens",
  "maximum context length",
  "prompt is too long",
  "maximum allowed number of output tokens",
  "max_tokens is too large",
  "max_output_tokens",
  "output token limit",
] as const;

const KEY_REJECTED_STATUSES: ReadonlySet<number> = new Set([401, 403]);

interface ErrorShape {
  statusCode?: unknown;
  status?: unknown;
  message?: string;
  lastError?: unknown;
  responseHeaders?: unknown;
  responseBody?: unknown;
}

function responseHeaderOf(err: unknown, header: string): string | null {
  for (const candidate of [err, (err as ErrorShape | undefined)?.lastError]) {
    const headers = (candidate as ErrorShape | undefined)?.responseHeaders;
    if (!headers || typeof headers !== "object") continue;
    for (const [name, value] of Object.entries(headers as Record<string, unknown>))
      if (name.toLowerCase() === header && typeof value === "string") return value;
  }
  return null;
}

function ownStatus(err: ErrorShape | undefined): number | null {
  if (typeof err?.statusCode === "number") return err.statusCode;
  if (typeof err?.status === "number") return err.status;
  return null;
}

function statusOf(err: unknown): number | null {
  const anyErr = err as ErrorShape | undefined;
  return ownStatus(anyErr) ?? ownStatus(anyErr?.lastError as ErrorShape | undefined);
}

function bodyOf(err: unknown): string {
  for (const candidate of [err, (err as ErrorShape | undefined)?.lastError]) {
    const body = (candidate as ErrorShape | undefined)?.responseBody;
    if (typeof body === "string") return body.toLowerCase();
  }
  return "";
}

function readErrorParts(err: unknown): {
  statusCode: number | null;
  message: string;
  body: string;
} {
  const anyErr = err as ErrorShape | undefined;
  const message = (anyErr?.message ?? String(err ?? "")).toLowerCase();
  return { statusCode: statusOf(err), message, body: bodyOf(err) };
}

export function classifyProviderError(err: unknown): SubkitProviderErrorKind {
  if (err instanceof LlmGenerationAborted) return "other";
  if (err instanceof LlmProviderError && err.kind !== "other") return err.kind;
  if (isUnsupportedFunctionality(err)) return "model_unsupported";
  const { statusCode, message, body } = readErrorParts(err);
  if (statusCode !== null && KEY_REJECTED_STATUSES.has(statusCode)) return "key_rejected";
  const text = `${message} ${body}`;
  if (KEY_REJECTED_PATTERNS.some((pattern) => text.includes(pattern))) return "key_rejected";

  if (EXHAUSTED_PATTERNS.some((pattern) => message.includes(pattern))) {
    return "context_length_exceeded";
  }
  if (statusCode === 429 && TRANSIENT_QUOTA_PATTERNS.some((pattern) => text.includes(pattern)))
    return "rate_limit";
  if (statusCode === 402 || QUOTA_PATTERNS.some((pattern) => text.includes(pattern))) {
    return "quota_exhausted";
  }
  if (statusCode === 429 || message.includes("rate limit")) return "rate_limit";
  if (message.includes("overloaded") || statusCode === 529) return "overloaded";
  if (message.includes("timeout") || message.includes("etimedout")) return "timeout";
  if (statusCode !== null && (statusCode >= 500 || statusCode === 503)) return "network_5xx";
  if (NETWORK_PATTERNS.some((pattern) => message.includes(pattern))) return "network_5xx";
  return "other";
}

const UNREACHABLE_PATTERNS = [
  "overloaded",
  "service unavailable",
  "temporarily unavailable",
  "internal server error",
  "timeout",
  "econnrefused",
  "etimedout",
  "econnreset",
  "connection was closed",
  "cannot connect to api",
  "fetch failed",
] as const;

function upstreamStatusOf(err: unknown): number | null {
  const stated = err instanceof LlmProviderError ? err.details?.upstream_status : undefined;
  return typeof stated === "number" ? stated : statusOf(err);
}

export function isTransientProviderError(err: unknown): boolean {
  const status = upstreamStatusOf(err);
  if (status !== null) return status >= 500 || status === 408;
  if (err instanceof LlmProviderError && err.kind === "overloaded") return true;
  const { message } = readErrorParts(err);
  return UNREACHABLE_PATTERNS.some((pattern) => message.includes(pattern));
}

export function isRefusedProviderRequest(err: unknown): boolean {
  const status = upstreamStatusOf(err);
  return status !== null && status >= 400 && status < 500 && status !== 408;
}

export function isModelNotFoundError(err: unknown): boolean {
  const { statusCode, message, body } = readErrorParts(err);
  if (statusCode === 404) return true;
  const text = `${message} ${body}`;
  return MODEL_NOT_FOUND_PATTERNS.some((pattern) => text.includes(pattern));
}

export function usageResultOf(err: unknown): "error" | "key_rejected" {
  return classifyProviderError(err) === "key_rejected" ? "key_rejected" : "error";
}

export function isFallbackEligible(err: unknown): boolean {
  const kind = classifyProviderError(err);
  return (
    kind === "rate_limit" ||
    kind === "quota_exhausted" ||
    kind === "overloaded" ||
    kind === "context_length_exceeded" ||
    kind === "network_5xx" ||
    kind === "timeout" ||
    kind === "model_unsupported"
  );
}

export function shouldFallBack(
  err: unknown,
  primaryProvider: string,
  fallbackProvider: string,
): boolean {
  if (!isFallbackEligible(err)) return false;
  return !(
    classifyProviderError(err) === "quota_exhausted" && primaryProvider === fallbackProvider
  );
}

function parseRetryAt(message: string): string | null {
  const regainAccessUtc = /regain access on (\d{4}-\d{2}-\d{2}) at (\d{2}:\d{2}) utc/i.exec(
    message,
  );
  if (regainAccessUtc?.[1] && regainAccessUtc[2]) {
    return new Date(`${regainAccessUtc[1]}T${regainAccessUtc[2]}:00.000Z`).toISOString();
  }
  const regainAccess = /regain access on ([^.]+)/i.exec(message);
  if (regainAccess?.[1]) {
    const retryAt = regainAccess[1].trim();
    const parsed = new Date(retryAt);
    return Number.isNaN(parsed.getTime()) ? retryAt : parsed.toISOString();
  }
  const retryAfter = /retry after ([^.]+)/i.exec(message);
  if (retryAfter?.[1]) {
    const retryAt = retryAfter[1].trim();
    const parsed = new Date(retryAt);
    return Number.isNaN(parsed.getTime()) ? retryAt : parsed.toISOString();
  }
  return null;
}

export function buildProviderErrorDetails(
  err: unknown,
  nowMs: number = Date.now(),
): Record<string, unknown> | undefined {
  const anyErr = err as ErrorShape | undefined;
  const statusCode = statusOf(err);
  const message = anyErr?.message ?? (err instanceof Error ? err.message : String(err));
  const retryAt = parseRetryAt(message);
  const headerMs = retryAfterHeaderMs(responseHeaderOf(err, "retry-after"), nowMs);
  const details: Record<string, unknown> = {};
  if (statusCode !== null) details.upstream_status = statusCode;
  if (retryAt) details.retry_at = retryAt;
  if (headerMs !== null) details.retry_after_seconds = Math.ceil(headerMs / 1000);
  return Object.keys(details).length > 0 ? details : undefined;
}

export function llmProviderErrorKind(err: unknown): LlmProviderError["kind"] {
  const kind = classifyProviderError(err);
  return kind === "network_5xx" || kind === "timeout" ? "other" : kind;
}

export function toLlmProviderError(err: unknown): LlmProviderError {
  const message = err instanceof Error ? err.message : String(err);
  return new LlmProviderError(llmProviderErrorKind(err), message, buildProviderErrorDetails(err));
}

export function isToolSchemaError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /(?:input_schema|invalid schema for (?:function|tool)|function[.]parameters|tools[.[]\d+.*schema|unknown name|function_declarations|invalid json payload)/i.test(
    message,
  );
}
