import type { Executor } from "../../db/client.ts";
import {
  assertMockProviderAllowed,
  loadPilotLanguageModel,
  type PilotRoute,
} from "../../llm/index.ts";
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
  options?: { funded_trial?: PilotRoute | null },
) {
  if (provider === "mock") {
    assertMockProviderAllowed();
    return createMockLanguageModel(modelId);
  }
  if (options && "funded_trial" in options) {
    const trial = options.funded_trial;
    if (!trial || !exec || trial.provider !== provider || trial.model !== modelId)
      throw new Error("hosted trial route no longer matches its server-only model configuration");
    return await loadPilotLanguageModel(exec, trial);
  }
  return await resolveSdkModel(provider, modelId, tenantId, exec);
}
