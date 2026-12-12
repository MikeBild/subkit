import { type AiConnectionCheckCode, isAiConnectionCheckCode } from "@shared/ai-setup.ts";
import { ApiError } from "@/api/client";
import type { TranslationKey } from "@/lib/i18n";

export interface ModelCheckFailure {
  code: AiConnectionCheckCode;
  reason: string | null;
  suggestedModel: string | null;
  termsUrl: string | null;
}

export const MODEL_CHECK_SENTENCE: Readonly<Record<AiConnectionCheckCode, TranslationKey>> = {
  ai_connection_key_rejected: "modelCheck.code.ai_connection_key_rejected",
  ai_connection_quota_exhausted: "modelCheck.code.ai_connection_quota_exhausted",
  ai_connection_model_not_found: "modelCheck.code.ai_connection_model_not_found",
  ai_connection_timeout: "modelCheck.code.ai_connection_timeout",
  ai_connection_model_refused: "modelCheck.code.ai_connection_model_refused",
};

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function safeUrl(value: unknown): string | null {
  const raw = text(value);
  if (!raw) return null;
  try {
    return new URL(raw).protocol === "https:" ? raw : null;
  } catch {
    return null;
  }
}

export function modelCheckFailureOf(input: {
  code?: unknown;
  reason?: unknown;
  suggested_model?: unknown;
  suggested_model_terms_url?: unknown;
}): ModelCheckFailure | null {
  if (!isAiConnectionCheckCode(input.code)) return null;
  const suggestedModel =
    input.code === "ai_connection_key_rejected" ? null : text(input.suggested_model);
  return {
    code: input.code,
    reason: text(input.reason),
    suggestedModel,
    termsUrl: suggestedModel ? safeUrl(input.suggested_model_terms_url) : null,
  };
}

export function modelCheckFailure(error: unknown): ModelCheckFailure | null {
  if (!(error instanceof ApiError) || error.status !== 422) return null;
  return modelCheckFailureOf({ code: error.code, ...(error.details ?? {}) });
}
