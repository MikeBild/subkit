import { createAmazonBedrock } from "@ai-sdk/amazon-bedrock";
import { anthropic, createAnthropic } from "@ai-sdk/anthropic";
import { createAzure } from "@ai-sdk/azure";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createVertex } from "@ai-sdk/google-vertex";
import { createVertexAnthropic } from "@ai-sdk/google-vertex/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModelV4 } from "@ai-sdk/provider";
import {
  DIRECT_AI_PROVIDERS,
  type LLM_SETUP_STATUSES,
  OPENAI_DEFAULT_BASE_URL,
} from "@shared/llm-providers.ts";
import {
  addToolInputExamplesMiddleware,
  type LanguageModel,
  type Tool,
  wrapLanguageModel,
} from "ai";
import { getConfig, LLM_ENV_CONFIG_PATHS } from "../../config/index.ts";
import type { Executor } from "../../db/client.ts";
import { envSnapshot, isEnvKey } from "../../env.ts";
import { logger } from "../../logging/index.ts";
import { LlmAccessMissing } from "../errors.ts";
import {
  type CatalogModelProvider,
  DEFAULT_MODELS,
  type DefaultModelRole,
  defaultModelFor,
  isCatalogModelProvider,
  modelFamilyMismatch,
} from "../model-catalog-view.ts";
import { loadConnectionLanguageModel } from "./connection-model.ts";
import type { ConnectionQuote } from "./connection-pricing.ts";
import { connectionProvider } from "./connection-transport.ts";
import {
  envOpenAiWireApi,
  openAiLanguageModel,
  responsesLanguageModel,
} from "./openai-language-model.ts";
import { assertOperatorKeyAllowed, modelTenantContext } from "./operator-key-guard.ts";
import { fetchWithResponseTimeout } from "./response-timeout.ts";

const CONFIG_UNINITIALIZED = Symbol("config_uninitialized");

function readConfigByPath(p: string[], tenantId?: string): unknown | typeof CONFIG_UNINITIALIZED {
  let cfg: unknown;
  try {
    cfg = getConfig(tenantId);
  } catch {
    return CONFIG_UNINITIALIZED;
  }
  for (const seg of p) {
    if (typeof cfg !== "object" || cfg === null) return undefined;
    cfg = (cfg as Record<string, unknown>)[seg];
  }
  return cfg;
}

export const DIRECT_PROVIDER_KINDS = DIRECT_AI_PROVIDERS;

export type DirectProviderKind = (typeof DIRECT_PROVIDER_KINDS)[number];
export type ProviderKind = "gateway" | "mock" | DirectProviderKind;
type ProviderState = ProviderKind | "unconfigured";

export interface ModelInitOptions {
  connectionId?: string;
  exec?: Executor;
  providerEnvVar?: string;
  tenantId?: string;
  providerOverride?: ProviderKind;
  defaultModel?: string;
  modelOverride?: string;
  apiKeyOverride?: string;
  baseUrlOverride?: string;
  serverOnlyRoute?: boolean;
  directOpenAi?: boolean;
}

export interface ResolvedModel {
  quote?: ConnectionQuote | null;
  connectionId?: string;
  provider: ProviderKind;
  modelId: string;
  model: LanguageModel | string;
}

export class ProviderMisconfiguredError extends Error {
  readonly setting: string | null;
  constructor(providerKind: ProviderKind | "gateway", detail: string, setting?: string) {
    super(`LLM provider '${providerKind}' is misconfigured: ${detail}`);
    this.name = "ProviderMisconfiguredError";
    this.setting = setting ?? null;
  }
}

const PROVIDER_MODEL_SETTING: Record<DirectProviderKind, string> = {
  anthropic: "ANTHROPIC_MODEL",
  openai: "OPENAI_MODEL",
  gemini: "GEMINI_MODEL",
  azure: "AZURE_MODEL",
  bedrock: "BEDROCK_MODEL",
  vertex: "VERTEX_MODEL",
};

export function configuredProviderModel(
  provider: DirectProviderKind,
  tenantId?: string,
): string | undefined {
  return readEnv(PROVIDER_MODEL_SETTING[provider], tenantId);
}

const PROVIDER_BASE_URL_SETTING: Record<CatalogModelProvider, string> = {
  anthropic: "ANTHROPIC_BASE_URL",
  openai: "OPENAI_BASE_URL",
  gemini: "GEMINI_BASE_URL",
};

export function enforcesModelFamily(provider: string, tenantId?: string): boolean {
  if (!isCatalogModelProvider(provider)) return false;
  return !readEnv(PROVIDER_BASE_URL_SETTING[provider], tenantId);
}

const PROVIDER_KEY_SETTING: Record<CatalogModelProvider, string> = {
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
  gemini: "GEMINI_API_KEY",
};

export type ModelKeyOwner = "workspace" | "operator";

function workspaceLlmOverlay(tenantId: string) {
  try {
    return getConfig().tenants[tenantId]?.llm;
  } catch {
    return undefined;
  }
}

export function workspaceOwnsProviderKey(tenantId: string, provider: string): boolean {
  if (!isCatalogModelProvider(provider)) return false;
  if (readEnv(PROVIDER_BASE_URL_SETTING[provider], tenantId)) return false;
  const effective = readEnv(PROVIDER_KEY_SETTING[provider], tenantId);
  const overlay = workspaceLlmOverlay(tenantId);
  if (!effective || !overlay) return false;
  return (
    overlay.providers?.[provider]?.api_key === effective ||
    (overlay.provider === provider && overlay.api_key === effective)
  );
}

function workspaceKeyProvider(
  tenantId: string,
  providerEnvVar: string,
): CatalogModelProvider | undefined {
  const overlay = workspaceLlmOverlay(tenantId);
  const provider = overlay?.provider;
  if (!provider || !isCatalogModelProvider(provider)) return undefined;
  if (!workspaceOwnsProviderKey(tenantId, provider)) return undefined;
  const route = LLM_ENV_CONFIG_PATHS[providerEnvVar]?.[1];
  const named = route ? (overlay as Record<string, unknown>)[route] : undefined;
  if (route !== "provider" && typeof named === "string" && named.length > 0) return undefined;
  return provider;
}

export function modelKeyOwner(
  provider: ProviderKind,
  tenantId: string | undefined,
  apiKeyOverride?: string,
): ModelKeyOwner {
  if (!isCatalogModelProvider(provider)) return "operator";
  if (apiKeyOverride) {
    return readEnv(PROVIDER_BASE_URL_SETTING[provider], tenantId) ? "operator" : "workspace";
  }
  return tenantId && workspaceOwnsProviderKey(tenantId, provider) ? "workspace" : "operator";
}

export function providerDefaultModel(
  provider: ProviderState,
  role: DefaultModelRole = "primary",
  tenantId?: string,
): string | undefined {
  if (provider === "unconfigured") return undefined;
  if (provider === "mock") return DEFAULT_MODELS.anthropic[role];
  if (provider === "gateway") return readEnv("AI_GATEWAY_MODEL", tenantId);
  const configured = configuredProviderModel(provider, tenantId);
  if (!isCatalogModelProvider(provider)) return configured;
  const familyRequired = enforcesModelFamily(provider, tenantId);
  const preferred = role === "primary" || !familyRequired ? configured : undefined;
  if (preferred && !(familyRequired && modelFamilyMismatch(provider, preferred))) {
    return preferred;
  }
  return defaultModelFor(provider, role);
}

export function modelForProvider(
  provider: ProviderState,
  model: string | null | undefined,
  role: DefaultModelRole = "primary",
  tenantId?: string,
): string | undefined {
  if (provider === "unconfigured") return undefined;
  const chosen = model?.trim();
  if (
    chosen &&
    !(enforcesModelFamily(provider, tenantId) && modelFamilyMismatch(provider, chosen))
  ) {
    return chosen;
  }
  if (chosen) {
    logger.warn({
      module: "llm",
      action: "model.family_mismatch",
      msg: "configured model belongs to another provider; using the provider default instead",
      provider,
      model: chosen,
    });
  }
  return providerDefaultModel(provider, role, tenantId);
}

export function missingModelError(provider: DirectProviderKind): ProviderMisconfiguredError {
  const setting = PROVIDER_MODEL_SETTING[provider];
  return new ProviderMisconfiguredError(
    provider,
    `no model or deployment is configured. Set llm.model or ${setting} in the Cockpit, settings API, or with \`subkit settings configure\`.`,
    setting,
  );
}

export function readLlmSetting(name: string, tenantId?: string): string | undefined {
  return readEnv(name, tenantId);
}

function readEnv(name: string, tenantId?: string): string | undefined {
  const cfgPath = LLM_ENV_CONFIG_PATHS[name];
  if (cfgPath) {
    const v = readConfigByPath(cfgPath, tenantId);
    if (v !== CONFIG_UNINITIALIZED) {
      if (typeof v === "string" && v.length > 0) return v;
      if (typeof v === "boolean") return v ? "true" : "false";
      if (typeof v === "number") return String(v);
      return undefined;
    }
  }
  const raw = isEnvKey(name) ? envSnapshot()[name] : undefined;
  return raw && raw.length > 0 ? raw : undefined;
}

function requireEnv(name: string, provider: ProviderKind, tenantId?: string): string {
  const value = readEnv(name, tenantId);
  if (!value) {
    throw new ProviderMisconfiguredError(
      provider,
      `${name} is not set. Configure it in the Cockpit, settings API, or with \`subkit settings configure\`.`,
      name,
    );
  }
  return value;
}

function isDirectProviderKind(value: string): value is DirectProviderKind {
  return DIRECT_PROVIDER_KINDS.includes(value as DirectProviderKind);
}

interface ProviderSetupReport {
  detected: ProviderState;
  status: (typeof LLM_SETUP_STATUSES)[number];
  ok: boolean;
  message: string;
  missing: ReadonlyArray<string>;
}

const PROVIDER_REQUIREMENTS: Record<DirectProviderKind, ReadonlyArray<string>> = {
  anthropic: ["ANTHROPIC_API_KEY"],
  openai: ["OPENAI_API_KEY"],
  gemini: ["GEMINI_API_KEY"],
  azure: ["AZURE_API_KEY"],
  bedrock: ["AWS_REGION"],
  vertex: ["GOOGLE_VERTEX_PROJECT", "GOOGLE_VERTEX_LOCATION"],
};

function missingProviderCredentials(provider: DirectProviderKind, tenantId?: string): string[] {
  const has = (key: string) => Boolean(readEnv(key, tenantId));
  const missing = PROVIDER_REQUIREMENTS[provider].filter((name) => !has(name));
  if (missing.length > 0) return missing;
  if (provider === "azure" && !has("AZURE_RESOURCE_NAME") && !has("AZURE_BASE_URL")) {
    return ["AZURE_RESOURCE_NAME|AZURE_BASE_URL"];
  }
  if (provider === "bedrock") {
    return ["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"].filter((name) => !has(name));
  }
  if (
    provider === "vertex" &&
    !has("VERTEX_API_KEY") &&
    !(has("VERTEX_CLIENT_EMAIL") && has("VERTEX_PRIVATE_KEY")) &&
    !has("GOOGLE_APPLICATION_CREDENTIALS")
  ) {
    return ["VERTEX_API_KEY|VERTEX_SERVICE_ACCOUNT|GOOGLE_APPLICATION_CREDENTIALS"];
  }
  return missing;
}

export function missingProviderSettings(provider: string, tenantId?: string): string[] {
  return isDirectProviderKind(provider) ? missingProviderCredentials(provider, tenantId) : [];
}

function directCandidates(tenantId?: string): DirectProviderKind[] {
  const configured = readConfigByPath(["llm", "model"], tenantId);
  const model = typeof configured === "string" ? configured : undefined;
  return DIRECT_PROVIDER_KINDS.filter(
    (provider) =>
      missingProviderCredentials(provider, tenantId).length === 0 &&
      Boolean(model || providerDefaultModel(provider, "primary", tenantId)),
  );
}

export function mockProviderAllowed(): boolean {
  if (readEnv("NODE_ENV") !== "production") return true;
  return readConfigByPath(["llm", "allow_mock"]) === true;
}

export function assertMockProviderAllowed(): void {
  if (mockProviderAllowed()) return;
  throw new ProviderMisconfiguredError(
    "mock",
    "test responses are disabled in production. Set up an AI provider or explicitly enable llm.allow_mock.",
    "llm.allow_mock",
  );
}

function missingAccessMessage(ambiguous = false): string {
  return ambiguous
    ? "Several AI providers are configured. Choose one under Settings → AI & models or with `subkit ai setup`."
    : "Set up an AI provider under Settings → AI & models or with `subkit ai setup`.";
}

export function validateProviderSetup(tenantId?: string): ProviderSetupReport {
  const { provider: detected, ambiguous } = selectProvider(tenantId ? { tenantId } : undefined);
  if (detected === "unconfigured") {
    return {
      detected,
      status: ambiguous ? "ambiguous" : "unconfigured",
      ok: false,
      message: missingAccessMessage(ambiguous),
      missing: ambiguous ? [] : ["LLM_PROVIDER"],
    };
  }
  if (detected === "mock") {
    const ok = mockProviderAllowed();
    return {
      detected,
      status: "mock",
      ok,
      message: ok
        ? "This engine uses test responses. Choose a provider in AI access to make real model calls."
        : "Test responses are disabled in production. Choose a provider in AI access.",
      missing: [],
    };
  }
  const missing =
    detected === "gateway"
      ? ["AI_GATEWAY_API_KEY", "AI_GATEWAY_MODEL"].filter((name) => !readEnv(name, tenantId))
      : missingProviderCredentials(detected, tenantId);
  if (detected !== "gateway" && missing.length === 0) {
    const configured = readConfigByPath(["llm", "model"], tenantId);
    const model = typeof configured === "string" ? configured : undefined;
    if (!modelForProvider(detected, model, "primary", tenantId)) {
      missing.push(PROVIDER_MODEL_SETTING[detected]);
    }
  }
  return {
    detected,
    status: missing.length > 0 ? "unconfigured" : "ok",
    ok: missing.length === 0,
    message:
      missing.length > 0
        ? `${detected} needs ${missing.join(", ")}. Complete it under Settings → AI & models or with \`subkit ai setup\`.`
        : `provider=${detected} ready`,
    missing,
  };
}

type ProviderSelectionOptions = Pick<
  ModelInitOptions,
  "providerEnvVar" | "providerOverride" | "tenantId"
>;

function selectProvider(options?: ProviderSelectionOptions): {
  provider: ProviderState;
  ambiguous?: boolean;
} {
  if (options?.providerOverride) return { provider: options.providerOverride };

  const providerEnvVar = options?.providerEnvVar ?? "LLM_PROVIDER";
  const tenantId = options?.tenantId;
  const own = tenantId ? workspaceKeyProvider(tenantId, providerEnvVar) : undefined;
  if (own) return { provider: own };
  if (readEnv("AI_GATEWAY_API_KEY", tenantId) && readEnv("AI_GATEWAY_MODEL", tenantId)) {
    return { provider: "gateway" };
  }

  const configured = readEnv(providerEnvVar, tenantId)?.toLowerCase();
  if (configured === "mock" || (configured && isDirectProviderKind(configured))) {
    return { provider: configured };
  }
  if (configured === "ai_gateway" || configured === "gateway") return { provider: "gateway" };
  if (configured || providerEnvVar !== "LLM_PROVIDER") return { provider: "unconfigured" };

  const candidates = directCandidates(tenantId);
  return {
    provider: candidates[0] && candidates.length === 1 ? candidates[0] : "unconfigured",
    ambiguous: candidates.length > 1,
  };
}

export function detectConfiguredProvider(options?: ProviderSelectionOptions): ProviderState {
  return selectProvider(options).provider;
}

function resolveGatewayModel(
  defaultModel: string,
  modelOverride?: string,
  tenantId?: string,
): ResolvedModel {
  requireEnv("AI_GATEWAY_API_KEY", "gateway", tenantId);
  const gatewayModel = requireEnv("AI_GATEWAY_MODEL", "gateway", tenantId);
  const modelId = modelOverride ?? gatewayModel ?? defaultModel;
  return {
    provider: "gateway",
    modelId,
    model: modelId,
  };
}

function anthropicOptions(
  tenantId?: string,
  apiKeyOverride?: string,
  baseUrlOverride?: string,
): Record<string, unknown> {
  const options: Record<string, unknown> = {
    apiKey: apiKeyOverride ?? requireEnv("ANTHROPIC_API_KEY", "anthropic", tenantId),
    headers: { "anthropic-beta": "context-1m-2025-08-07" },
    fetch: fetchWithResponseTimeout(),
  };
  const baseURL = baseUrlOverride ?? readEnv("ANTHROPIC_BASE_URL", tenantId);
  if (baseURL) options.baseURL = baseURL;
  return options;
}

function resolveAnthropic(
  defaultModel: string,
  modelOverride?: string,
  tenantId?: string,
  apiKeyOverride?: string,
  baseUrlOverride?: string,
): ResolvedModel {
  const modelId = modelOverride ?? readEnv("ANTHROPIC_MODEL", tenantId) ?? defaultModel;
  const provider = createAnthropic(anthropicOptions(tenantId, apiKeyOverride, baseUrlOverride));
  return {
    provider: "anthropic",
    modelId,
    model: provider(modelId) as unknown as LanguageModel,
  };
}

export function nativeWebSearchSetting(tenantId?: string): boolean {
  try {
    return getConfig(tenantId).llm.web_search === true;
  } catch {
    return false;
  }
}

export function anthropicWebSearchApplies(
  provider: string,
  modelId: string,
  enabled: boolean,
): boolean {
  return provider === "anthropic" && /claude/i.test(modelId) && enabled === true;
}

export function buildAnthropicWebSearchTool(maxUses: number): Tool {
  return anthropic.tools.webSearch_20250305({ maxUses }) as unknown as Tool;
}

export function readOpenAiBaseUrl(tenantId?: string): string | undefined {
  return readEnv("OPENAI_BASE_URL", tenantId);
}

function resolveOpenAi(
  defaultModel: string,
  modelOverride?: string,
  tenantId?: string,
  apiKeyOverride?: string,
  direct = false,
  baseUrlOverride?: string,
): ResolvedModel {
  const modelId = modelOverride ?? readEnv("OPENAI_MODEL", tenantId) ?? defaultModel;
  const baseURL = baseUrlOverride ?? (direct ? undefined : readOpenAiBaseUrl(tenantId));
  const apiKey = apiKeyOverride ?? requireEnv("OPENAI_API_KEY", "openai", tenantId);
  const endpoint = {
    baseURL: baseURL ?? OPENAI_DEFAULT_BASE_URL,
    apiKey,
    fetch: Object.assign(fetchWithResponseTimeout(), { preconnect: () => {} }),
  };
  const provider = createOpenAI(endpoint);
  const model = openAiLanguageModel(provider, endpoint, modelId, envOpenAiWireApi(baseURL));
  return {
    provider: "openai",
    modelId,
    model,
  };
}

function resolveGemini(
  defaultModel: string,
  modelOverride?: string,
  tenantId?: string,
  apiKeyOverride?: string,
  baseUrlOverride?: string,
): ResolvedModel {
  const modelId = modelOverride ?? readEnv("GEMINI_MODEL", tenantId) ?? defaultModel;
  const geminiOptions: Record<string, unknown> = {
    apiKey: apiKeyOverride ?? requireEnv("GEMINI_API_KEY", "gemini", tenantId),
    fetch: fetchWithResponseTimeout(),
  };
  const baseURL = baseUrlOverride ?? readEnv("GEMINI_BASE_URL", tenantId);
  if (baseURL) geminiOptions.baseURL = baseURL;
  const provider = createGoogleGenerativeAI(geminiOptions);
  return {
    provider: "gemini",
    modelId,
    model: provider(modelId) as unknown as LanguageModel,
  };
}

function resolveAzure(
  defaultModel: string,
  modelOverride?: string,
  tenantId?: string,
  apiKeyOverride?: string,
): ResolvedModel {
  const modelId = modelOverride ?? readEnv("AZURE_MODEL", tenantId) ?? defaultModel;
  const azureOptions: Record<string, unknown> = {
    apiKey: apiKeyOverride ?? requireEnv("AZURE_API_KEY", "azure", tenantId),
  };
  const resourceName = readEnv("AZURE_RESOURCE_NAME", tenantId);
  const baseURL = readEnv("AZURE_BASE_URL", tenantId);
  if (!resourceName && !baseURL) {
    throw new ProviderMisconfiguredError(
      "azure",
      "Either AZURE_RESOURCE_NAME or AZURE_BASE_URL needs to be set.",
      "AZURE_RESOURCE_NAME or AZURE_BASE_URL",
    );
  }
  if (resourceName) azureOptions.resourceName = resourceName;
  if (baseURL) azureOptions.baseURL = baseURL;
  const apiVersion = readEnv("AZURE_API_VERSION", tenantId);
  if (apiVersion) azureOptions.apiVersion = apiVersion;
  const deploymentBasedUrls = readEnv("AZURE_USE_DEPLOYMENT_BASED_URLS", tenantId);
  if (deploymentBasedUrls !== undefined) {
    azureOptions.useDeploymentBasedUrls = deploymentBasedUrls === "true";
  }
  azureOptions.fetch = fetchWithResponseTimeout();
  const provider = createAzure(azureOptions);
  return {
    provider: "azure",
    modelId,
    model: responsesLanguageModel(provider.responses(modelId)) as unknown as LanguageModel,
  };
}

function resolveBedrock(
  defaultModel: string,
  modelOverride?: string,
  tenantId?: string,
  apiKeyOverride?: string,
): ResolvedModel {
  const modelId = modelOverride ?? readEnv("BEDROCK_MODEL", tenantId) ?? defaultModel;
  const region = requireEnv("AWS_REGION", "bedrock", tenantId);
  const bedrockOptions: Record<string, unknown> = apiKeyOverride
    ? { region, apiKey: apiKeyOverride }
    : {
        region,
        accessKeyId: requireEnv("AWS_ACCESS_KEY_ID", "bedrock", tenantId),
        secretAccessKey: requireEnv("AWS_SECRET_ACCESS_KEY", "bedrock", tenantId),
      };
  bedrockOptions.fetch = fetchWithResponseTimeout();
  const sessionToken = readEnv("AWS_SESSION_TOKEN", tenantId);
  if (sessionToken) bedrockOptions.sessionToken = sessionToken;
  const baseURL = readEnv("AWS_BASE_URL", tenantId);
  if (baseURL) bedrockOptions.baseURL = baseURL;
  const provider = createAmazonBedrock(bedrockOptions);
  return {
    provider: "bedrock",
    modelId,
    model: provider(modelId) as unknown as LanguageModel,
  };
}

function resolveVertex(
  defaultModel: string,
  modelOverride?: string,
  tenantId?: string,
  apiKeyOverride?: string,
): ResolvedModel {
  const modelId = modelOverride ?? readEnv("VERTEX_MODEL", tenantId) ?? defaultModel;
  const vertexApiKey = apiKeyOverride ?? readEnv("VERTEX_API_KEY", tenantId);
  const vertexClientEmail = readEnv("VERTEX_CLIENT_EMAIL", tenantId);
  const vertexPrivateKey = readEnv("VERTEX_PRIVATE_KEY", tenantId);
  const googleCredentials = readEnv("GOOGLE_APPLICATION_CREDENTIALS", tenantId);
  if (!vertexApiKey && !(vertexClientEmail && vertexPrivateKey) && !googleCredentials) {
    throw new ProviderMisconfiguredError(
      "vertex",
      "Vertex requires VERTEX_API_KEY, VERTEX_CLIENT_EMAIL + VERTEX_PRIVATE_KEY, or GOOGLE_APPLICATION_CREDENTIALS.",
    );
  }

  if (modelId.startsWith("claude")) {
    const anthropicVertexOptions: Record<string, unknown> = { fetch: fetchWithResponseTimeout() };
    const project = readEnv("VERTEX_PROJECT", tenantId);
    const location = readEnv("VERTEX_LOCATION", tenantId);
    if (project) anthropicVertexOptions.project = project;
    if (location) anthropicVertexOptions.location = location;
    if (vertexClientEmail && vertexPrivateKey) {
      anthropicVertexOptions.googleAuthOptions = {
        credentials: {
          client_email: vertexClientEmail,
          private_key: vertexPrivateKey,
        },
      };
    } else if (googleCredentials) {
      anthropicVertexOptions.googleAuthOptions = {
        keyFilename: googleCredentials,
      };
    }
    const provider = createVertexAnthropic(anthropicVertexOptions);
    return {
      provider: "vertex",
      modelId,
      model: provider(modelId) as unknown as LanguageModel,
    };
  }

  const vertexOptions: Record<string, unknown> = { fetch: fetchWithResponseTimeout() };
  if (vertexApiKey) vertexOptions.apiKey = vertexApiKey;
  const project = readEnv("VERTEX_PROJECT", tenantId);
  const location = readEnv("VERTEX_LOCATION", tenantId);
  if (project) vertexOptions.project = project;
  if (location) vertexOptions.location = location;
  const provider = createVertex(vertexOptions);
  return {
    provider: "vertex",
    modelId,
    model: provider(modelId) as unknown as LanguageModel,
  };
}

export function sendsToolInputExamplesNatively(provider: ProviderKind, modelId: string): boolean {
  return provider === "anthropic" || (provider === "vertex" && modelId.startsWith("claude"));
}

export function withToolInputExamples(
  model: LanguageModel | string,
  provider: ProviderKind,
  modelId: string,
): LanguageModel | string {
  if (typeof model === "string") return model;
  if (sendsToolInputExamplesNatively(provider, modelId)) return model;
  return wrapLanguageModel({
    model: model as LanguageModelV4,
    middleware: addToolInputExamplesMiddleware(),
  });
}

async function resolveModel(options?: ModelInitOptions): Promise<ResolvedModel> {
  const providerEnvVar = options?.providerEnvVar ?? "LLM_PROVIDER";
  const requestedDefault = options?.defaultModel?.trim() || undefined;
  const requestedOverride = options?.modelOverride?.trim() || undefined;
  const tenantId = options?.tenantId;
  const apiKey = options?.apiKeyOverride;

  const { provider, ambiguous } = selectProvider({
    providerEnvVar,
    ...(tenantId ? { tenantId } : {}),
    ...(options?.providerOverride ? { providerOverride: options.providerOverride } : {}),
  });

  if (provider === "unconfigured") {
    throw new LlmAccessMissing(missingAccessMessage(ambiguous));
  }

  if (provider === "mock") {
    assertMockProviderAllowed();
    return {
      provider: "mock",
      modelId: requestedOverride ?? requestedDefault ?? DEFAULT_MODELS.anthropic.primary,
      model: "mock:never-dispatched",
    };
  }

  if (provider === "gateway") {
    return resolveGatewayModel(requestedDefault ?? "", requestedOverride, tenantId);
  }

  const candidate =
    requestedOverride ?? configuredProviderModel(provider, tenantId) ?? requestedDefault;
  const modelId = modelForProvider(provider, candidate, "primary", tenantId);
  if (!modelId) throw missingModelError(provider);
  const defaultModel = modelId;
  const modelOverride = modelId;

  switch (provider) {
    case "anthropic":
      return resolveAnthropic(
        defaultModel,
        modelOverride,
        tenantId,
        apiKey,
        options?.baseUrlOverride,
      );
    case "openai":
      return resolveOpenAi(
        defaultModel,
        modelOverride,
        tenantId,
        apiKey,
        options?.directOpenAi,
        options?.baseUrlOverride,
      );
    case "gemini":
      return resolveGemini(defaultModel, modelOverride, tenantId, apiKey, options?.baseUrlOverride);
    case "azure":
      return resolveAzure(defaultModel, modelOverride, tenantId, apiKey);
    case "bedrock":
      return resolveBedrock(defaultModel, modelOverride, tenantId, apiKey);
    case "vertex":
      return resolveVertex(defaultModel, modelOverride, tenantId, apiKey);
  }
}

export async function initializeModel(options?: ModelInitOptions): Promise<ResolvedModel> {
  const tenantId = modelTenantContext(options?.tenantId);
  if (options?.connectionId) {
    const modelId = options.modelOverride ?? options.defaultModel;
    if (!tenantId || !options.exec || !modelId)
      throw new LlmAccessMissing("A named connection requires a workspace and model.");
    const connection = await loadConnectionLanguageModel(
      options.exec,
      tenantId,
      options.connectionId,
      modelId,
    );
    return {
      provider: connectionProvider(connection.kind),
      modelId,
      model: connection.model,
      quote: connection.quote,
      connectionId: options.connectionId,
    };
  }
  if (tenantId && !options?.serverOnlyRoute) {
    const policy = getConfig(tenantId).llm.connection_policy;
    if (policy.allowlist !== undefined || policy.gateway_id)
      throw new LlmAccessMissing("This workspace requires an allowed named AI connection.");
  }
  const resolveOptions = { ...options, ...(tenantId ? { tenantId } : {}) };
  const provider = detectConfiguredProvider(resolveOptions);
  if (
    !options?.serverOnlyRoute &&
    provider !== "mock" &&
    (provider === "unconfigured" ||
      modelKeyOwner(provider, tenantId, options?.apiKeyOverride) !== "workspace")
  ) {
    await assertOperatorKeyAllowed(tenantId, options?.exec);
  }
  return resolveModel(resolveOptions);
}
