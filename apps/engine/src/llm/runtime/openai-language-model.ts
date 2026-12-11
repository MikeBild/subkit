import type { OpenAIProvider } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import {
  InvalidResponseDataError,
  type LanguageModelV4,
  type LanguageModelV4CallOptions,
  type LanguageModelV4Middleware,
  type LanguageModelV4StreamPart,
} from "@ai-sdk/provider";
import { type AiConnectionKind, OPENAI_DEFAULT_BASE_URL } from "@shared/llm-providers.ts";
import { defaultSettingsMiddleware, wrapLanguageModel } from "ai";

export type OpenAiWireApi = "responses" | "chat_completions";

export const COMPATIBLE_PROVIDER_NAME = "subkit-compatible";

export function connectionOpenAiWireApi(kind: AiConnectionKind): OpenAiWireApi {
  return kind === "openai" ? "responses" : "chat_completions";
}

export function envOpenAiWireApi(baseUrl: string | null | undefined): OpenAiWireApi {
  if (!baseUrl) return "responses";
  try {
    return new URL(baseUrl).origin === new URL(OPENAI_DEFAULT_BASE_URL).origin
      ? "responses"
      : "chat_completions";
  } catch {
    return "chat_completions";
  }
}

const RESPONSES_DEFAULTS = defaultSettingsMiddleware({
  settings: { providerOptions: { openai: { store: false } } },
});

export function responsesLanguageModel(model: LanguageModelV4): LanguageModelV4 {
  return wrapLanguageModel({ model, middleware: RESPONSES_DEFAULTS });
}

function compatibleParams(input: LanguageModelV4CallOptions): LanguageModelV4CallOptions {
  const { reasoning, ...rest } = input;
  const params = reasoning === "none" ? rest : input;
  const strict = params.providerOptions?.openai?.strictJsonSchema;
  if (typeof strict !== "boolean") return params;
  return {
    ...params,
    providerOptions: {
      ...params.providerOptions,
      [COMPATIBLE_PROVIDER_NAME]: {
        ...params.providerOptions?.[COMPATIBLE_PROVIDER_NAME],
        strictJsonSchema: strict,
      },
    },
  };
}

const MISSING_FINISH_REASON = "Response stream ended without a finish reason.";

function missingFinishReason(part: LanguageModelV4StreamPart): boolean {
  return (
    part.type === "error" &&
    InvalidResponseDataError.isInstance(part.error) &&
    part.error.message === MISSING_FINISH_REASON
  );
}

export function toleratingMissingFinishReason(): TransformStream<
  LanguageModelV4StreamPart,
  LanguageModelV4StreamPart
> {
  let missing = false;
  return new TransformStream({
    transform(part, controller) {
      if (missingFinishReason(part)) {
        missing = true;
        return;
      }
      if (part.type === "finish" && missing) {
        controller.enqueue({ ...part, finishReason: { unified: "interrupted", raw: undefined } });
        return;
      }
      controller.enqueue(part);
    },
  });
}

const COMPATIBLE_OPTIONS: LanguageModelV4Middleware = {
  specificationVersion: "v4",
  transformParams: async ({ params }) => compatibleParams(params),
  wrapStream: async ({ doStream }) => {
    const result = await doStream();
    return { ...result, stream: result.stream.pipeThrough(toleratingMissingFinishReason()) };
  },
};

type EndpointFetch = NonNullable<Parameters<typeof createOpenAICompatible>[0]["fetch"]>;

export interface CompatibleEndpoint {
  baseURL: string;
  apiKey: string;
  fetch: EndpointFetch;
}

export function compatibleLanguageModel(
  endpoint: CompatibleEndpoint,
  modelId: string,
): LanguageModelV4 {
  const provider = createOpenAICompatible({
    name: COMPATIBLE_PROVIDER_NAME,
    baseURL: endpoint.baseURL,
    apiKey: endpoint.apiKey,
    fetch: endpoint.fetch,
    includeUsage: true,
    supportsStructuredOutputs: true,
  });
  return wrapLanguageModel({
    model: provider.languageModel(modelId),
    middleware: COMPATIBLE_OPTIONS,
  });
}

export function openAiLanguageModel(
  provider: OpenAIProvider,
  endpoint: CompatibleEndpoint,
  modelId: string,
  api: OpenAiWireApi,
): LanguageModelV4 {
  return api === "responses"
    ? responsesLanguageModel(provider.responses(modelId))
    : compatibleLanguageModel(endpoint, modelId);
}
