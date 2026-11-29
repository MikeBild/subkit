import type { Config } from "./schema.ts";
import { setDeep } from "./walk.ts";

export const LLM_ENV_CONFIG_PATHS: Record<string, string[]> = {
  LLM_PROVIDER: ["llm", "provider"],
  LLM_FALLBACK_PROVIDER: ["llm", "fallback_provider"],
  SUMMARIZE_LLM_PROVIDER: ["llm", "summarize_provider"],
  SUMMARIZE_MODEL: ["llm", "summarize_model"],
  TRANSCRIPTION_PROVIDER: ["llm", "transcription_provider"],
  TRANSCRIPTION_MODEL: ["llm", "transcription_model"],
  LLM_CONTEXT_1M: ["llm", "context_1m"],
  ANTHROPIC_API_KEY: ["llm", "providers", "anthropic", "api_key"],
  ANTHROPIC_MODEL: ["llm", "providers", "anthropic", "model"],
  ANTHROPIC_BASE_URL: ["llm", "providers", "anthropic", "base_url"],
  OPENAI_API_KEY: ["llm", "providers", "openai", "api_key"],
  OPENAI_MODEL: ["llm", "providers", "openai", "model"],
  OPENAI_BASE_URL: ["llm", "providers", "openai", "base_url"],
  GEMINI_API_KEY: ["llm", "providers", "gemini", "api_key"],
  GEMINI_MODEL: ["llm", "providers", "gemini", "model"],
  GEMINI_BASE_URL: ["llm", "providers", "gemini", "base_url"],
  AZURE_API_KEY: ["llm", "providers", "azure", "api_key"],
  AZURE_MODEL: ["llm", "providers", "azure", "model"],
  AZURE_BASE_URL: ["llm", "providers", "azure", "base_url"],
  AZURE_RESOURCE_NAME: ["llm", "providers", "azure", "resource_name"],
  AZURE_API_VERSION: ["llm", "providers", "azure", "api_version"],
  AZURE_USE_DEPLOYMENT_BASED_URLS: ["llm", "providers", "azure", "use_deployment_based_urls"],
  BEDROCK_MODEL: ["llm", "providers", "bedrock", "model"],
  AWS_REGION: ["llm", "providers", "bedrock", "region"],
  AWS_ACCESS_KEY_ID: ["llm", "providers", "bedrock", "access_key_id"],
  AWS_SECRET_ACCESS_KEY: ["llm", "providers", "bedrock", "secret_access_key"],
  AWS_SESSION_TOKEN: ["llm", "providers", "bedrock", "session_token"],
  AWS_BASE_URL: ["llm", "providers", "bedrock", "base_url"],
  VERTEX_API_KEY: ["llm", "providers", "vertex", "api_key"],
  VERTEX_MODEL: ["llm", "providers", "vertex", "model"],
  VERTEX_PROJECT: ["llm", "providers", "vertex", "project"],
  VERTEX_LOCATION: ["llm", "providers", "vertex", "location"],
  VERTEX_CLIENT_EMAIL: ["llm", "providers", "vertex", "client_email"],
  VERTEX_PRIVATE_KEY: ["llm", "providers", "vertex", "private_key"],
  GOOGLE_APPLICATION_CREDENTIALS: ["llm", "providers", "vertex", "google_application_credentials"],
  GOOGLE_VERTEX_PROJECT: ["llm", "providers", "vertex", "project"],
  GOOGLE_VERTEX_LOCATION: ["llm", "providers", "vertex", "location"],
  AI_GATEWAY_API_KEY: ["llm", "providers", "ai_gateway", "api_key"],
  AI_GATEWAY_MODEL: ["llm", "providers", "ai_gateway", "model"],
};

export function seedLlmEnvironment(
  config: Config,
  env: Record<string, string | undefined>,
): Config {
  const seed = structuredClone(config);
  const document = seed as unknown as Record<string, unknown>;
  for (const [name, path] of Object.entries(LLM_ENV_CONFIG_PATHS)) {
    const incoming = env[name]?.trim();
    if (!incoming) continue;
    const current = path.reduce<unknown>(
      (value, part) => (value as Record<string, unknown> | null | undefined)?.[part],
      seed,
    );
    if (current !== null && current !== undefined && current !== "") continue;
    const isRoute = path.length === 2 && path[1]?.endsWith("provider");
    const value = isRoute ? incoming.toLowerCase() : incoming;
    setDeep(document, path, isRoute && value === "gateway" ? "ai_gateway" : value);
  }
  if (env.SUBKIT_ALLOW_MOCK === "1") seed.llm.allow_mock = true;
  return seed;
}
