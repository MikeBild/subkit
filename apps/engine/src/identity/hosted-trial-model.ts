import { readEnv } from "../env.ts";
import type { LlmProviderKind } from "../llm/index.ts";

const DIRECT = new Set<LlmProviderKind>(["anthropic", "openai", "gemini"]);
const OPENAI_PRESET = {
  provider: "openai" as const,
  base_url: "https://api.openai.com/v1",
  model: "gpt-5.4-mini-2026-03-17",
  max_input_tokens: 180_000,
  max_output_tokens: 2_048,
  input_eur_per_million: 2,
  output_eur_per_million: 10,
};

export interface HostedTrialModelConfig {
  provider: LlmProviderKind;
  api_key: string;
  base_url: string;
  model: string;
  max_input_tokens: number;
  max_output_tokens: number;
  max_cost_eur: number;
}

function positive(raw: string | undefined): number | null {
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : null;
}
export function hostedTrialModelConfig(): HostedTrialModelConfig | null {
  if (readEnv("HOSTED_TRIAL_ENABLED") === "false") return null;
  const presetKey = readEnv("HOSTED_TRIAL_OPENAI_API_KEY");
  if (presetKey) {
    const max_cost_eur =
      Math.ceil(
        ((OPENAI_PRESET.max_input_tokens * OPENAI_PRESET.input_eur_per_million +
          OPENAI_PRESET.max_output_tokens * OPENAI_PRESET.output_eur_per_million) /
          1_000_000) *
          1_000_000,
      ) / 1_000_000;
    return { ...OPENAI_PRESET, api_key: presetKey, max_cost_eur };
  }
  if (readEnv("HOSTED_TRIAL_ENABLED") !== "true") return null;
  const provider = readEnv("HOSTED_TRIAL_LLM_PROVIDER")?.toLowerCase() as LlmProviderKind;
  const api_key = readEnv("HOSTED_TRIAL_LLM_API_KEY");
  const base_url = readEnv("HOSTED_TRIAL_LLM_BASE_URL")?.trim();
  const model = readEnv("HOSTED_TRIAL_LLM_MODEL")?.trim();
  const max_input_tokens = positive(readEnv("HOSTED_TRIAL_MAX_INPUT_TOKENS"));
  const max_output_tokens = positive(readEnv("HOSTED_TRIAL_MAX_OUTPUT_TOKENS"));
  const input = positive(readEnv("HOSTED_TRIAL_INPUT_EUR_PER_MILLION"));
  const output = positive(readEnv("HOSTED_TRIAL_OUTPUT_EUR_PER_MILLION"));
  if (
    !DIRECT.has(provider) ||
    !api_key ||
    !model ||
    !base_url ||
    !max_input_tokens ||
    !max_output_tokens ||
    !input ||
    !output
  )
    return null;
  try {
    const endpoint = new URL(base_url);
    if (endpoint.protocol !== "https:" && readEnv("NODE_ENV") === "production") return null;
  } catch {
    return null;
  }
  return {
    provider,
    api_key,
    base_url,
    model,
    max_input_tokens,
    max_output_tokens,
    max_cost_eur:
      Math.ceil(((max_input_tokens * input + max_output_tokens * output) / 1_000_000) * 1_000_000) /
      1_000_000,
  };
}
