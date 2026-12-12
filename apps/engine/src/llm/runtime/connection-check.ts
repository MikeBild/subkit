import { AI_CONNECTION_CHECK_CODES, type AiConnectionCheckCode } from "@shared/ai-setup.ts";
import { scrubString } from "@shared/redaction.ts";
import { defaultModelFor } from "../model-catalog-view.ts";
import { isChatModelId, withoutDatedDuplicates } from "../model-kind.ts";
import { classifyProviderError, isModelNotFoundError } from "../provider-errors.ts";

export { AI_CONNECTION_CHECK_CODES, type AiConnectionCheckCode };

export interface AiConnectionCheckFailure {
  code: AiConnectionCheckCode;
  reason: string;
}

export interface AiConnectionSuggestion {
  suggested_model: string;
  suggested_model_terms_url?: string;
}

export const AI_CONNECTION_CHECK_MESSAGES: Readonly<Record<AiConnectionCheckCode, string>> = {
  ai_connection_key_rejected: "The provider rejected the API key.",
  ai_connection_quota_exhausted:
    "The provider accepted the API key, but there is no credit or quota left.",
  ai_connection_model_not_found: "The provider does not offer this model to this key.",
  ai_connection_timeout: "The model did not answer in time.",
  ai_connection_model_refused:
    "The model did not answer. Check the server, model ID and credentials.",
};

export const MAX_CHECK_REASON_CHARS = 300;
const URL_IN_TEXT = /https?:\/\/[^\s"'<>)]+/gi;
const OPENROUTER_TERMS_URL = "https://openrouter.ai/terms";

interface ErrorLike {
  message?: unknown;
  statusCode?: unknown;
  responseBody?: unknown;
  lastError?: unknown;
}

function providerText(err: unknown): string {
  const shaped = err as ErrorLike | undefined;
  const inner = (shaped?.lastError as ErrorLike | undefined) ?? shaped;
  const message = typeof inner?.message === "string" ? inner.message.trim() : "";
  if (message) return message;
  if (typeof inner?.responseBody === "string" && inner.responseBody.trim())
    return inner.responseBody.trim();
  if (typeof inner?.statusCode === "number") return `HTTP ${inner.statusCode}`;
  return err instanceof Error ? err.message : String(err ?? "");
}

export function connectionCheckReason(text: string, secrets: readonly (string | null)[]): string {
  let out = text;
  for (const secret of secrets)
    if (secret && secret.length >= 4) out = out.split(secret).join("***");
  out = out.replace(URL_IN_TEXT, (match) => {
    try {
      const url = new URL(match);
      return `${url.protocol}//${url.host}`;
    } catch {
      return "[url]";
    }
  });
  out = scrubString(out).replace(/\s+/g, " ").trim();
  return out.length > MAX_CHECK_REASON_CHARS ? `${out.slice(0, MAX_CHECK_REASON_CHARS - 1)}…` : out;
}

export function connectionCheckFailure(
  err: unknown,
  options: { timedOut: boolean; timeoutMs: number; secrets: readonly (string | null)[] },
): AiConnectionCheckFailure | null {
  if (options.timedOut)
    return {
      code: "ai_connection_timeout",
      reason: `No answer within ${Math.ceil(options.timeoutMs / 1000)} s.`,
    };
  const kind = classifyProviderError(err);
  if (kind === "rate_limit" || kind === "overloaded") return null;
  const reason = connectionCheckReason(providerText(err), options.secrets);
  if (kind === "key_rejected") return { code: "ai_connection_key_rejected", reason };
  if (kind === "quota_exhausted") return { code: "ai_connection_quota_exhausted", reason };
  if (isModelNotFoundError(err)) return { code: "ai_connection_model_not_found", reason };
  if (kind === "timeout") return { code: "ai_connection_timeout", reason };
  return { code: "ai_connection_model_refused", reason };
}

const SIZE_TAG = /(?:^|[:\-_/])(\d+(?:\.\d+)?)b(?=$|[:\-_.])/i;

function sizeOf(model: string): number | null {
  const match = SIZE_TAG.exec(model);
  return match?.[1] ? Number(match[1]) : null;
}

function smallest(
  candidates: readonly string[],
  measure: (model: string) => number | null,
  limit: number | null,
): string | null {
  const measured = candidates
    .map((model) => ({ model, value: measure(model) }))
    .filter(
      (entry): entry is { model: string; value: number } =>
        entry.value !== null && (limit === null || entry.value < limit),
    )
    .sort((a, b) => a.value - b.value || a.model.localeCompare(b.model));
  return measured[0]?.model ?? null;
}

export function smallerConnectionModel(input: {
  kind: string;
  selected: string;
  models: readonly string[];
  outputPrice(model: string): number | null;
}): string | null {
  const chat = withoutDatedDuplicates([...new Set(input.models)].filter(isChatModelId));
  const others = chat.filter((model) => model !== input.selected);
  if (others.length === 0) return null;
  const light = defaultModelFor(input.kind, "light");
  if (light && others.includes(light)) return light;
  const price = (model: string) => (model.endsWith(":free") ? 0 : input.outputPrice(model));
  const byPrice = smallest(others, price, price(input.selected));
  if (byPrice) return byPrice;
  return smallest(others, sizeOf, sizeOf(input.selected));
}

export function suggestionFor(model: string): AiConnectionSuggestion {
  return model.endsWith(":free")
    ? { suggested_model: model, suggested_model_terms_url: OPENROUTER_TERMS_URL }
    : { suggested_model: model };
}
