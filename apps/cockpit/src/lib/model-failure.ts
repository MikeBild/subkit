import {
  PROVIDER_LIMITED,
  PROVIDER_QUOTA_EXHAUSTED,
  SPEND_LIMIT_REACHED,
} from "@shared/error-taxonomy.ts";
import type { Translate, TranslationKey } from "@/lib/i18n";

export type ModelFailureKind =
  | "provider_quota_exhausted"
  | "provider_rate_limited"
  | "provider_overloaded"
  | "provider_unreachable"
  | "provider_refused"
  | "model_unsupported"
  | "tool_schema_invalid"
  | "provider_context_too_large"
  | "spend_limit_reached"
  | "ai_access_missing"
  | "key_rejected"
  | "provider_timeout";

export type ModelFailureWait = { unit: "seconds" | "minutes" | "hours"; count: number };

export interface ModelFailureCause {
  kind: ModelFailureKind;
  retryAt: string | null;
  wait: ModelFailureWait | null;
  timeoutSeconds: number | null;
  sentence: TranslationKey;
  next: TranslationKey;
}

const SENTENCE: Record<ModelFailureKind, TranslationKey> = {
  provider_quota_exhausted: "chat.cause.provider_quota_exhausted",
  provider_rate_limited: "chat.cause.provider_rate_limited",
  provider_overloaded: "chat.cause.provider_overloaded",
  provider_unreachable: "chat.cause.provider_unreachable",
  provider_refused: "chat.cause.provider_refused",
  model_unsupported: "chat.cause.model_unsupported",
  tool_schema_invalid: "chat.cause.tool_schema_invalid",
  provider_context_too_large: "chat.cause.provider_context_too_large",
  spend_limit_reached: "chat.cause.spend_limit_reached",
  ai_access_missing: "chat.cause.ai_access_missing",
  key_rejected: "chat.cause.key_rejected",
  provider_timeout: "chat.cause.provider_timeoutUnknown",
};

const NEXT: Record<ModelFailureKind, TranslationKey> = {
  provider_quota_exhausted: "modelFailure.next.quota",
  provider_rate_limited: "modelFailure.next.retrySoon",
  provider_overloaded: "modelFailure.next.retrySoon",
  provider_unreachable: "modelFailure.next.retrySoon",
  provider_refused: "modelFailure.next.otherModel",
  model_unsupported: "modelFailure.next.otherModel",
  tool_schema_invalid: "modelFailure.next.toolSchema",
  provider_context_too_large: "modelFailure.next.newConversation",
  spend_limit_reached: "modelFailure.next.spendLimit",
  ai_access_missing: "modelFailure.next.connectProvider",
  key_rejected: "modelFailure.next.replaceKey",
  provider_timeout: "modelFailure.next.retrySoon",
};

export function modelFailureKind(code: string, kind?: unknown): ModelFailureKind | null {
  switch (code) {
    case PROVIDER_QUOTA_EXHAUSTED:
      return "provider_quota_exhausted";
    case PROVIDER_LIMITED:
      return "provider_rate_limited";
    case SPEND_LIMIT_REACHED:
      return "spend_limit_reached";
    case "llm_tool_schema_invalid":
      return "tool_schema_invalid";
    case "llm_provider_unavailable":
      if (kind === "model_unsupported") return "model_unsupported";
      if (kind === "request_refused") return "provider_refused";
      return kind === "overloaded" ? "provider_overloaded" : "provider_unreachable";
    case "llm_provider_unreachable":
      return "provider_unreachable";
    case "llm_context_too_large":
      return "provider_context_too_large";
    case "ai_access_missing":
      return "ai_access_missing";
    case "llm_key_rejected":
      return "key_rejected";
    case "llm_timeout":
      return "provider_timeout";
    default:
      return null;
  }
}

export function modelFailureWait(retryAt: string | null, now: number): ModelFailureWait | null {
  if (retryAt === null) return null;
  const at = Date.parse(retryAt);
  if (!Number.isFinite(at)) return null;
  const seconds = Math.ceil((at - now) / 1000);
  if (seconds <= 0) return null;
  if (seconds < 60) return { unit: "seconds", count: seconds };
  if (seconds < 2 * 3600) return { unit: "minutes", count: Math.ceil(seconds / 60) };
  return { unit: "hours", count: Math.ceil(seconds / 3600) };
}

export function modelFailureCause(
  code: string | null | undefined,
  kind?: unknown,
  retry_at?: unknown,
  options: { now?: number; timeout_ms?: unknown; phase?: unknown } = {},
): ModelFailureCause | null {
  const failure = code ? modelFailureKind(code, kind) : null;
  if (!failure) return null;
  const retryAt = typeof retry_at === "string" && retry_at ? retry_at : null;
  const wait = modelFailureWait(retryAt, options.now ?? Date.now());
  const timeoutSeconds =
    failure === "provider_timeout" && typeof options.timeout_ms === "number"
      ? Math.ceil(options.timeout_ms / 1000)
      : null;
  let sentence = SENTENCE[failure];
  let next = NEXT[failure];
  if (failure === "provider_quota_exhausted" && retryAt)
    sentence = "chat.cause.provider_quota_exhaustedUntil";
  if (failure === "provider_timeout" && timeoutSeconds !== null)
    sentence =
      options.phase === "chunk" ? "chat.cause.provider_stalled" : "chat.cause.provider_timeout";
  if (wait && (next === "modelFailure.next.retrySoon" || next === "modelFailure.next.quota"))
    next = "modelFailure.next.retryIn";
  return { kind: failure, retryAt, wait, timeoutSeconds, sentence, next };
}

export function modelFailureText(
  cause: ModelFailureCause,
  t: Translate,
  formatTime: (iso: string) => string,
): { sentence: string; next: string } {
  const wait = cause.wait
    ? t(`modelFailure.wait.${cause.wait.unit}`, { count: cause.wait.count })
    : "";
  return {
    sentence: t(cause.sentence, {
      time: cause.retryAt ? formatTime(cause.retryAt) : "",
      seconds: cause.timeoutSeconds ?? 0,
    }),
    next: t(cause.next, { wait }),
  };
}
