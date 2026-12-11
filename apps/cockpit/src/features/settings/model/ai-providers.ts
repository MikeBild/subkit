import {
  AI_PROVIDER_KEY_PAGES,
  isWorkspaceAiProvider,
  WORKSPACE_AI_PROVIDERS,
  type WorkspaceAiProvider,
} from "@shared/llm-providers.ts";
import type { TranslationKey } from "@/lib/i18n";

export const PROVIDER_MARK: Readonly<Record<string, string>> = {
  openai: "AI",
  anthropic: "AN",
  gemini: "GE",
  azure: "AZ",
  bedrock: "BR",
  vertex: "VX",
  ai_gateway: "GW",
};

export const PROVIDER_KEY_PAGES = AI_PROVIDER_KEY_PAGES;
export const OWN_KEY_PROVIDERS = WORKSPACE_AI_PROVIDERS;
export type OwnKeyProvider = WorkspaceAiProvider;
export const isOwnKeyProvider = isWorkspaceAiProvider;

export const OWN_KEY_PROVIDER_COPY: Readonly<
  Record<OwnKeyProvider, { name: TranslationKey; line: TranslationKey; placeholder: string }>
> = {
  anthropic: {
    name: "aiAccess.provider.anthropic",
    line: "aiAccess.provider.anthropic.line",
    placeholder: "sk-ant-…",
  },
  openai: {
    name: "aiAccess.provider.openai",
    line: "aiAccess.provider.openai.line",
    placeholder: "sk-…",
  },
  gemini: {
    name: "aiAccess.provider.gemini",
    line: "aiAccess.provider.gemini.line",
    placeholder: "AIza…",
  },
};

export type AiAccessRefusal =
  | "keyRejected"
  | "quotaExhausted"
  | "unreachable"
  | "modelUnavailable"
  | "providerUnavailable"
  | "keyRequired";

const REFUSAL_OF_CODE: Readonly<Record<string, AiAccessRefusal>> = {
  llm_key_rejected: "keyRejected",
  llm_provider_quota_exhausted: "quotaExhausted",
  llm_provider_unreachable: "unreachable",
  llm_model_unavailable: "modelUnavailable",
  llm_provider_unavailable: "providerUnavailable",
  llm_key_required: "keyRequired",
};

export function aiAccessRefusal(code: string | null): AiAccessRefusal | null {
  return REFUSAL_OF_CODE[code ?? ""] ?? null;
}

export const AI_ACCESS_REFUSAL_KEY: Readonly<Record<AiAccessRefusal, TranslationKey>> = {
  keyRejected: "aiAccess.keyRejected",
  quotaExhausted: "aiAccess.quotaExhausted",
  unreachable: "aiAccess.unreachable",
  modelUnavailable: "aiAccess.modelUnavailable",
  providerUnavailable: "aiAccess.providerUnavailable",
  keyRequired: "aiAccess.keyRequired",
};
