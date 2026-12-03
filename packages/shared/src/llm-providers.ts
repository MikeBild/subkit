import { z } from "zod";

export const WORKSPACE_AI_PROVIDERS = ["anthropic", "openai", "gemini"] as const;
export const LLM_SETUP_STATUSES = ["ok", "unconfigured", "ambiguous", "mock"] as const;
export type WorkspaceAiProvider = (typeof WORKSPACE_AI_PROVIDERS)[number];

export const DIRECT_AI_PROVIDERS = [
  ...WORKSPACE_AI_PROVIDERS,
  "azure",
  "bedrock",
  "vertex",
] as const;
export const BOOTSTRAP_AI_PROVIDERS = ["mock", ...DIRECT_AI_PROVIDERS] as const;
export const CONFIGURED_AI_PROVIDERS = [...BOOTSTRAP_AI_PROVIDERS, "ai_gateway"] as const;
export const BOOTSTRAP_CONNECTION_PROTOCOLS = [
  "openai_compatible",
  "anthropic_compatible",
  "ollama",
] as const;
export const AI_CONNECTION_KINDS = [
  ...CONFIGURED_AI_PROVIDERS.filter((kind) => kind !== "mock"),
  ...BOOTSTRAP_CONNECTION_PROTOCOLS,
] as const;
export const AiConnectionBaseUrl = z
  .url()
  .max(2048)
  .refine((value) => {
    const url = new URL(value);
    return (
      ["https:", "http:"].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash
    );
  }, "Use an HTTP(S) URL without inline credentials, query, or fragment");

export type AiConnectionKind = (typeof AI_CONNECTION_KINDS)[number];
export const AI_MODEL_ROLES = [
  "chat",
  "authoring",
  "judge",
  "background",
  "summarize",
  "embeddings",
  "transcription",
  "pilot",
] as const;
export type AiModelRole = (typeof AI_MODEL_ROLES)[number];

export function requiresAiConnectionUrl(kind: AiConnectionKind): boolean {
  return ["openai_compatible", "anthropic_compatible", "ollama", "azure"].includes(kind);
}

export const AiProviderPresetSchema = z.object({
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  label: z.string().min(1),
  group: z.enum(["direct", "cloud", "eu-hosting", "gateway", "local", "custom"]),
  kind: z.enum(AI_CONNECTION_KINDS),
  defaultBaseUrl: z.url({ protocol: /^https?$/ }).nullable(),
  requiresKey: z.boolean().nullable(),
  keyHelpUrl: z.url({ protocol: /^https$/ }).nullable(),
});

export type AiProviderPreset = z.infer<typeof AiProviderPresetSchema>;

function direct(
  id: WorkspaceAiProvider,
  label: string,
  defaultBaseUrl: string,
  keyHelpUrl: string,
): AiProviderPreset & { defaultBaseUrl: string; keyHelpUrl: string } {
  return { id, label, group: "direct", kind: id, defaultBaseUrl, requiresKey: true, keyHelpUrl };
}

export const WORKSPACE_AI_PRESETS = {
  anthropic: direct(
    "anthropic",
    "Anthropic",
    "https://api.anthropic.com/v1",
    "https://console.anthropic.com/settings/keys",
  ),
  openai: direct(
    "openai",
    "OpenAI",
    "https://api.openai.com/v1",
    "https://platform.openai.com/api-keys",
  ),
  gemini: direct(
    "gemini",
    "Google Gemini",
    "https://generativelanguage.googleapis.com/v1beta",
    "https://aistudio.google.com/apikey",
  ),
} satisfies Record<WorkspaceAiProvider, AiProviderPreset>;

export const AI_PROVIDER_KEY_PAGES = Object.fromEntries(
  WORKSPACE_AI_PROVIDERS.map((id) => [id, WORKSPACE_AI_PRESETS[id].keyHelpUrl]),
) as Readonly<Record<WorkspaceAiProvider, string>>;

export const OPENAI_DEFAULT_BASE_URL = WORKSPACE_AI_PRESETS.openai.defaultBaseUrl;

function compatible(
  id: string,
  label: string,
  group: AiProviderPreset["group"],
  defaultBaseUrl: string | null,
  keyHelpUrl: string | null,
  requiresKey: boolean | null = true,
): AiProviderPreset {
  return { id, label, group, kind: "openai_compatible", defaultBaseUrl, requiresKey, keyHelpUrl };
}

function local(id: string, label: string, port: number, requiresKey: boolean | null = false) {
  return compatible(id, label, "local", `http://localhost:${port}/v1`, null, requiresKey);
}

export const OLLAMA_PRESET = {
  id: "ollama",
  label: "Ollama",
  group: "local",
  kind: "ollama",
  defaultBaseUrl: "http://localhost:11434",
  requiresKey: false,
  keyHelpUrl: null,
  starterModel: "qwen2.5:0.5b",
  macDownload: "https://ollama.com/download/mac",
} as const satisfies AiProviderPreset & { starterModel: string; macDownload: string };

export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";
export const AI_PROVIDER_PRESETS: readonly AiProviderPreset[] = [
  ...Object.values(WORKSPACE_AI_PRESETS),
  compatible(
    "mistral",
    "Mistral AI",
    "eu-hosting",
    "https://api.mistral.ai/v1",
    "https://docs.mistral.ai/getting-started/quickstarts/studio/activate-and-generate-api-key",
  ),
  compatible(
    "deepseek",
    "DeepSeek",
    "cloud",
    "https://api.deepseek.com",
    "https://api-docs.deepseek.com/",
  ),
  compatible(
    "groq",
    "Groq",
    "cloud",
    "https://api.groq.com/openai/v1",
    "https://console.groq.com/docs/openai",
  ),
  compatible(
    "cerebras",
    "Cerebras",
    "cloud",
    "https://api.cerebras.ai/v1",
    "https://inference-docs.cerebras.ai/",
  ),
  compatible("xai", "xAI", "cloud", "https://api.x.ai/v1", "https://docs.x.ai/"),
  compatible(
    "nebius",
    "Nebius Token Factory",
    "cloud",
    "https://api.tokenfactory.nebius.com/v1",
    "https://docs.tokenfactory.nebius.com/",
  ),
  compatible(
    "nvidia-nim",
    "NVIDIA NIM",
    "cloud",
    "https://integrate.api.nvidia.com/v1",
    "https://docs.api.nvidia.com/nim/",
  ),
  compatible(
    "together",
    "Together AI",
    "cloud",
    "https://api.together.xyz/v1",
    "https://www.together.ai/serverless-inference",
  ),
  compatible(
    "hugging-face",
    "Hugging Face Inference",
    "cloud",
    "https://router.huggingface.co/v1",
    "https://huggingface.co/docs/huggingface_hub/en/guides/inference",
  ),
  compatible(
    "ionos",
    "IONOS AI Model Hub",
    "eu-hosting",
    "https://openai.inference.de-txl.ionos.com/v1",
    "https://docs.ionos.com/cloud/ai/ai-model-hub/how-tos/tool-integration",
  ),
  compatible(
    "stackit",
    "STACKIT AI Model Serving",
    "eu-hosting",
    "https://api.openai-compat.model-serving.eu01.onstackit.cloud/v1",
    "https://docs.stackit.cloud/products/data-and-ai/ai-model-serving/faq/",
  ),
  compatible(
    "scaleway",
    "Scaleway Generative APIs",
    "eu-hosting",
    "https://api.scaleway.ai/v1",
    "https://www.scaleway.com/en/docs/generative-apis/how-to/query-reasoning-models/",
  ),
  compatible(
    "ovhcloud",
    "OVHcloud AI Endpoints",
    "eu-hosting",
    "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1",
    "https://www.ovhcloud.com/en/public-cloud/ai-endpoints/catalog/",
  ),
  compatible(
    "hostinger",
    "Hostinger AI Router",
    "gateway",
    "https://router.hostinger.com/v1",
    "https://www.hostinger.com/support/what-is-hostinger-ai-router-and-how-to-get-started/",
  ),
  compatible(
    "openrouter",
    "OpenRouter",
    "gateway",
    OPENROUTER_BASE_URL,
    "https://openrouter.ai/developers",
  ),
  compatible(
    "vercel",
    "Vercel AI Gateway",
    "gateway",
    "https://ai-gateway.vercel.sh/v1",
    "https://vercel.com/docs/ai-gateway",
  ),
  compatible("litellm", "LiteLLM Proxy", "gateway", null, "https://docs.litellm.ai/docs/", null),
  compatible("bifrost", "Bifrost", "gateway", null, "https://docs.getbifrost.ai/", null),
  OLLAMA_PRESET,
  local("lm-studio", "LM Studio", 1234),
  local("vllm", "vLLM", 8000),
  local("llama-cpp", "llama.cpp", 8080),
  local("localai", "LocalAI", 8080),
  local("jan", "Jan", 1337, true),
  compatible("other-openai", "Other (OpenAI-compatible)", "custom", null, null, null),
  {
    ...compatible("other-anthropic", "Other (Anthropic-compatible)", "custom", null, null, null),
    kind: "anthropic_compatible",
  },
];

export const LOCAL_AI_MODEL_PORTS = [
  ...new Set(
    AI_PROVIDER_PRESETS.flatMap((entry) =>
      entry.group === "local" && entry.defaultBaseUrl
        ? [Number(new URL(entry.defaultBaseUrl).port)]
        : [],
    ),
  ),
];

export function aiConnectionPreset(
  kind: AiConnectionKind,
  baseUrl: string | null,
  presetId: string | null = null,
) {
  const chosen = presetId
    ? AI_PROVIDER_PRESETS.find((preset) => preset.id === presetId && preset.kind === kind)
    : undefined;
  if (chosen) return chosen;
  const address =
    baseUrl ?? AI_PROVIDER_PRESETS.find((preset) => preset.id === kind)?.defaultBaseUrl;
  if (!address) return undefined;
  const normalized = new URL(address).href.replace(/\/+$/, "");
  return AI_PROVIDER_PRESETS.find(
    (preset) =>
      preset.kind === kind &&
      preset.defaultBaseUrl &&
      new URL(preset.defaultBaseUrl).href.replace(/\/+$/, "") === normalized,
  );
}

export function isAiProviderPresetId(id: unknown): id is string {
  return typeof id === "string" && AI_PROVIDER_PRESETS.some((preset) => preset.id === id);
}

export function isWorkspaceAiProvider(provider: unknown): provider is WorkspaceAiProvider {
  return WORKSPACE_AI_PROVIDERS.some((candidate) => candidate === provider);
}

export const MODEL_CAPABILITY_CHECKS = ["streaming", "tools", "strict_json", "embeddings"] as const;
export type ModelCapabilityCheck = (typeof MODEL_CAPABILITY_CHECKS)[number];

export interface AiConnectionTestResult {
  model: string;
  checks: ModelCapabilityCheck[];
  context_tokens: number | null;
  model_max_context_tokens?: number | null;
  estimated_usd: number | null;
  max_output_tokens_per_call: number;
  results: Partial<Record<ModelCapabilityCheck, boolean | null>>;
  suggested_roles: string[];
}

export function suggestedModelRoles(results: AiConnectionTestResult["results"]): AiModelRole[] {
  const roles: AiModelRole[] = [];
  if (results.streaming) roles.push("summarize", "chat");
  if (results.strict_json) roles.push("judge");
  if (results.streaming && results.tools && results.strict_json) roles.push("authoring");
  if (results.embeddings) roles.push("embeddings");
  return roles;
}
