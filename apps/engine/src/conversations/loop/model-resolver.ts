import type { Executor } from "../../db/client.ts";
import { hostedTrialModelConfig } from "../../identity/index.ts";
import { assertMockProviderAllowed } from "../../llm/index.ts";
import { createMockLanguageModel } from "../../llm/mock-stream.ts";
import { resolveLanguageModel as resolveSdkModel } from "../../llm/runtime/invoke.ts";
import type { LlmProviderKind } from "../../llm/types.ts";

export const DEFAULT_BUDGET = 24;

export const MAX_REPAIRS_PER_TURN = 2;

export type LoopProviderKind = LlmProviderKind | "mock";

export function answeringModelLabel(provider: LoopProviderKind, modelId: string): string {
  return provider === "mock" ? `mock:${modelId}` : modelId;
}

export async function resolveLanguageModel(
  provider: LoopProviderKind,
  modelId: string,
  tenantId?: string,
  exec?: Executor,
  options?: { funded_trial?: boolean },
) {
  if (provider === "mock") {
    assertMockProviderAllowed();
    return createMockLanguageModel(modelId);
  }
  const trial = hostedTrialModelConfig();
  if (options?.funded_trial && (!trial || trial.provider !== provider || trial.model !== modelId))
    throw new Error("hosted trial route no longer matches its server-only model configuration");
  const apiKeyOverride =
    options?.funded_trial && trial && trial.provider === provider && trial.model === modelId
      ? trial.api_key
      : undefined;
  return await resolveSdkModel(
    provider,
    modelId,
    tenantId,
    exec,
    apiKeyOverride,
    options?.funded_trial ? trial?.base_url : undefined,
    options?.funded_trial === true,
  );
}
