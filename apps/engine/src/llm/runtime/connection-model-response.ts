import { OPENROUTER_BASE_URL } from "@shared/llm-providers.ts";
import { ConnectionModelId } from "@shared/local-model-server.ts";
import { z } from "zod";
import { classifyLocalTarget } from "../../connectors/index.ts";

export const openRouterModelsUrl = `${OPENROUTER_BASE_URL}/models`;
export { ConnectionModelId };

const optionalMetadata = z.unknown().optional();

function modelList<T extends z.ZodObject>(entry: T) {
  return z
    .array(entry.nullable().catch(null))
    .refine((rows) => rows.length === 0 || rows.some((row) => row !== null))
    .transform((rows) => rows.filter((row) => row !== null));
}

const standardList = z.object({
  data: modelList(
    z.object({
      id: ConnectionModelId,
      context_length: optionalMetadata,
      max_input_tokens: optionalMetadata,
      supported_parameters: optionalMetadata,
      pricing: optionalMetadata,
    }),
  ),
});
const ollamaRemote = {
  remote_model: z.string().nullish(),
  remote_host: z.string().nullish(),
};
const ollamaList = z.object({
  models: modelList(z.object({ name: ConnectionModelId, ...ollamaRemote })),
});
const googleList = z.object({
  models: modelList(
    z.object({
      name: ConnectionModelId,
      inputTokenLimit: optionalMetadata,
      supportedGenerationMethods: z.array(z.string()).optional(),
    }),
  ),
});
const ollamaInfo = z
  .object({
    model_info: z.record(z.string(), z.unknown()).optional(),
    capabilities: z.array(z.string()).optional(),
    ...ollamaRemote,
    details: z.object({ family: z.string().optional() }).optional(),
  })
  .refine((info) => info.model_info || info.capabilities || info.details);

export type Dialect = "openai" | "anthropic" | "ollama" | "gemini";
export interface ModelDetails {
  model: string;
  context_tokens: number | null;
  advertised_tools: boolean | null;
  advertised_embeddings: boolean | null;
  pricing: {
    currency: "USD";
    input_per_mtok: number;
    output_per_mtok: number;
    per_request: number | null;
    cache_read_per_mtok?: number;
    cache_write_per_mtok?: number;
  } | null;
}

const unknownDetails = (model: string): ModelDetails => ({
  model,
  context_tokens: null,
  advertised_tools: null,
  advertised_embeddings: null,
  pricing: null,
});

function tokenLimit(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null;
}

export function loadedOllamaContext(data: unknown, model: string, maximum: number | null) {
  const parsed = z
    .object({
      models: z.array(
        z.object({ name: z.string(), context_length: optionalMetadata }).nullable().catch(null),
      ),
    })
    .safeParse(data);
  if (!parsed.success) return null;
  const tagged = (name: string) =>
    name.slice(name.lastIndexOf("/") + 1).includes(":") ? name : `${name}:latest`;
  const row = parsed.data.models.find((item) => item && tagged(item.name) === tagged(model));
  const active = tokenLimit(row?.context_length);
  return active === null ? null : Math.min(active, maximum ?? active);
}

function rate(value: unknown, multiplier: number): number | null {
  if (
    typeof value !== "number" &&
    !(typeof value === "string" && /^(?:0|[1-9]\d*)(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value))
  )
    return null;
  const amount = Number(value) * multiplier;
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

function gatewayPricing(raw: unknown): ModelDetails["pricing"] {
  const parsed = z
    .object({
      prompt: z.unknown(),
      completion: z.unknown(),
      request: optionalMetadata,
      input_cache_read: optionalMetadata,
      input_cache_write: optionalMetadata,
    })
    .safeParse(raw);
  if (!parsed.success) return null;
  const input = rate(parsed.data.prompt, 1_000_000);
  const output = rate(parsed.data.completion, 1_000_000);
  const perRequest = rate(parsed.data.request, 1);
  const cacheRead = rate(parsed.data.input_cache_read, 1_000_000);
  const cacheWrite = rate(parsed.data.input_cache_write, 1_000_000);
  if (input === null || output === null || (parsed.data.request != null && perRequest === null))
    return null;
  return {
    currency: "USD",
    input_per_mtok: input,
    output_per_mtok: output,
    per_request: perRequest,
    ...(cacheRead === null ? {} : { cache_read_per_mtok: cacheRead }),
    ...(cacheWrite === null ? {} : { cache_write_per_mtok: cacheWrite }),
  };
}

export function parseConnectionModelCatalog(
  dialect: Dialect,
  data: unknown,
  model: string | undefined,
  url: URL,
  ollamaScope: "all" | "local" = "all",
): AiConnectionModelsResult {
  let models: string[];
  const details = model ? unknownDetails(model) : undefined;
  switch (dialect) {
    case "ollama": {
      if (!model || !details) {
        models = ollamaList
          .parse(data)
          .models.filter(
            (entry) => ollamaScope === "all" || (!entry.remote_host && !entry.remote_model),
          )
          .map(({ name }) => name);
        break;
      }
      const info = ollamaInfo.parse(data);
      const architecture = info.model_info?.["general.architecture"] ?? info.details?.family;
      if (typeof architecture === "string")
        details.context_tokens = tokenLimit(info.model_info?.[`${architecture}.context_length`]);
      if (
        !info.remote_model &&
        !info.remote_host &&
        tokenLimit(info.model_info?.["general.parameter_count"]) &&
        classifyLocalTarget(url)
      ) {
        details.pricing = {
          currency: "USD",
          input_per_mtok: 0,
          output_per_mtok: 0,
          per_request: 0,
          cache_read_per_mtok: 0,
          cache_write_per_mtok: 0,
        };
      }
      details.advertised_tools = info.capabilities?.includes("tools") ?? null;
      details.advertised_embeddings = info.capabilities?.includes("embedding") ?? null;
      models = [model];
      break;
    }
    case "gemini": {
      const entries = googleList.parse(data).models;
      models = entries
        .filter((item) => item.supportedGenerationMethods?.includes("generateContent"))
        .map(({ name }) => name.replace(/^models\//, ""));
      if (model && details) {
        const item = entries.find(({ name }) => name.replace(/^models\//, "") === model);
        if (!item) return { status: "model_missing" };
        details.context_tokens = tokenLimit(item.inputTokenLimit);
        details.advertised_embeddings =
          item.supportedGenerationMethods?.includes("embedContent") ?? null;
        models = [model];
      }
      break;
    }
    default: {
      const entries = standardList.parse(data).data;
      models = entries.map(({ id }) => id);
      if (model && details) {
        const item = entries.find(({ id }) => id === model);
        if (!item) return { status: "model_missing" };
        details.context_tokens = tokenLimit(
          dialect === "anthropic" ? item.max_input_tokens : item.context_length,
        );
        const parameters = z.array(z.string()).safeParse(item.supported_parameters);
        details.advertised_tools = parameters.success ? parameters.data.includes("tools") : null;
        if (url.href === openRouterModelsUrl) details.pricing = gatewayPricing(item.pricing);
        models = [model];
      }
    }
  }
  return {
    status: "ok",
    models: [...new Set(models)].slice(0, 500),
    ...(details ? { details } : {}),
  };
}

export function readModelList(response: Response): Promise<unknown> {
  let bytes = 0;
  const bounded = response.body?.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        bytes += chunk.byteLength;
        if (bytes > 4_194_304)
          controller.error(new Error("AI model catalog response is too large"));
        else controller.enqueue(chunk);
      },
    }),
  );
  return new Response(bounded).json();
}

export type AiConnectionModelsResult =
  | { status: "ok"; models: string[]; details?: ModelDetails }
  | { status: "policy_refused"; reason: string }
  | { status: "missing" | "model_missing" | "unsupported" | "unreachable" | "key_rejected" };
