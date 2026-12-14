import type { AiModelRole } from "@shared/llm-providers.ts";
import type { LanguageModel } from "ai";
import { and, eq } from "drizzle-orm";
import type { ZodType } from "zod";
import { audit } from "../../audit/audit.ts";
import { AuditAction } from "../../audit/types.ts";
import type { ResolvedPrincipal } from "../../auth/types.ts";
import { getConfig } from "../../config/loader.ts";
import { type Executor, getDb } from "../../db/client.ts";
import { tenants } from "../../db/schema/index.ts";
import { log, logger } from "../../logging/index.ts";
import { zodToJsonSchema7 } from "../../mcp/json-schema.ts";
import {
  recordLlmCacheUsage,
  recordLlmCallDuration,
  recordLlmSpendLimitReached,
  recordLlmTokens,
} from "../../observability/instrumentation.ts";
import { instrument } from "../../observability/runtime-telemetry.ts";
import {
  account,
  actorFields,
  checkAndDecrement,
  contextCapFor,
  recordUsage,
  usageAttribution,
} from "../accounting/index.ts";
import {
  LlmAccessMissing,
  LlmContextTooLarge,
  LlmGenerationAborted,
  LlmOutputTruncated,
  LlmOutputUnreadable,
  LlmProviderError,
  LlmSpendLimitReached,
} from "../errors.ts";
import { getMockProvider, type MockResult } from "../mock-provider.ts";
import { unqualifyModelId } from "../model-catalog-view.ts";
import { llmProviderErrorKind, shouldFallBack, usageResultOf } from "../provider-errors.ts";
import type { LlmFlow, LlmProviderKind, ModelRoute, ModelRouteTarget, UserTurn } from "../types.ts";
import { AiSdkModel, type ModelAttemptFailure } from "./ai-sdk-model.ts";
import type { SubkitLlmAnsweredBy, SubkitLlmMessage } from "./base-types.ts";
import {
  type CacheBlocks,
  type CacheSystemMessage,
  openaiPromptCacheBreakpointSupported,
  promptCacheKeyForFlow,
  promptCacheSupported,
  toSystemMessages,
} from "./cache-blocks.ts";
import { type AssembledContext, assembleContext } from "./context-assembler.ts";
import { maybeWrapForDevtools } from "./devtools-wrap.ts";
import {
  assertMockProviderAllowed,
  detectConfiguredProvider,
  initializeModel,
  type ModelInitOptions,
  missingModelError,
  modelForProvider,
  readLlmSetting,
  validateProviderSetup,
  withToolInputExamples,
} from "./model-init.ts";
import {
  namedModelRoute,
  routeForTargets,
  routeOffersModel,
  withSettingsFallbackAccess,
} from "./role-route.ts";
import { safeParseJson } from "./safe-json.ts";

export async function resolveLanguageModel(
  provider: LlmProviderKind,
  modelId: string,
  tenantId?: string,
  exec?: Executor,
  apiKeyOverride?: string,
  baseUrlOverride?: string,
  serverOnlyRoute?: boolean,
): Promise<LanguageModel | string> {
  const bare = unqualifyModelId(modelId);
  const initOptions: ModelInitOptions = {
    providerOverride: provider,
    defaultModel: bare,
    modelOverride: bare,
    ...(tenantId ? { tenantId } : {}),
    ...(exec ? { exec } : {}),
    ...(apiKeyOverride ? { apiKeyOverride } : {}),
    ...(baseUrlOverride ? { baseUrlOverride } : {}),
    ...(serverOnlyRoute ? { serverOnlyRoute: true } : {}),
  };
  const resolved = await initializeModel(initOptions);
  return await maybeWrapForDevtools(
    withToolInputExamples(resolved.model, resolved.provider, resolved.modelId),
  );
}

function zodToJson(schema: ZodType): Record<string, unknown> {
  return zodToJsonSchema7(schema);
}

interface GlobalLlmStatus {
  status: ReturnType<typeof validateProviderSetup>["status"];
  provider_env: string | null;
  inferred_provider: LlmProviderKind | "unconfigured";
  fallback_provider_env: string | null;
  fallback_inferred_provider: LlmProviderKind | "unconfigured";
  summarize_provider_env: string | null;
  summarize_inferred_provider: LlmProviderKind | "unconfigured";
  summarize_model: string | null;
  summarize_configuration_error: string | null;
  gateway_key_set: boolean;
  gateway_model_set: boolean;
  anthropic_key_set: boolean;
  openai_key_set: boolean;
  gemini_key_set: boolean;
  azure_key_set: boolean;
  bedrock_key_set: boolean;
  vertex_api_key_set: boolean;
  vertex_service_account_set: boolean;
  configuration_error: string | null;
  default_primary: string;
  default_fallback: string;
}

export function globalLlmStatus(): GlobalLlmStatus {
  const cfg = getConfig().llm;
  const setup = validateProviderSetup();
  const inferred = setup.detected;
  const fallbackInferred = detectConfiguredProvider({ providerEnvVar: "LLM_FALLBACK_PROVIDER" });
  const summarizeProviderEnvVar = cfg.summarize_provider
    ? "SUMMARIZE_LLM_PROVIDER"
    : "LLM_PROVIDER";
  const summarizeInferred = detectConfiguredProvider({ providerEnvVar: summarizeProviderEnvVar });
  const providers = cfg.providers;
  const bedrock = providers.bedrock;
  const vertex = providers.vertex;
  const fallbackProvider = fallbackInferred === "unconfigured" ? inferred : fallbackInferred;
  const defaultPrimary = modelForProvider(inferred, cfg.model, "primary") ?? "";
  const defaultFallback =
    modelForProvider(fallbackProvider, cfg.fallback_model, "fallback") ??
    (fallbackProvider === inferred ? defaultPrimary : "");
  const configurationError =
    inferred !== "unconfigured" && inferred !== "gateway" && inferred !== "mock" && !defaultPrimary
      ? missingModelError(inferred).message
      : setup.ok
        ? null
        : setup.message;
  return {
    status: setup.status,
    provider_env: cfg.provider || null,
    inferred_provider: inferred,
    fallback_provider_env: cfg.fallback_provider ?? null,
    fallback_inferred_provider: fallbackInferred,
    summarize_provider_env: cfg.summarize_provider ?? null,
    summarize_inferred_provider: summarizeInferred,
    summarize_model: cfg.summarize_model || null,
    summarize_configuration_error: null,
    gateway_key_set: Boolean(providers.ai_gateway.api_key),
    gateway_model_set: Boolean(providers.ai_gateway.model),
    anthropic_key_set: Boolean(providers.anthropic.api_key),
    openai_key_set: Boolean(providers.openai.api_key),
    gemini_key_set: Boolean(providers.gemini.api_key),
    azure_key_set: Boolean(providers.azure.api_key),
    bedrock_key_set: Boolean(bedrock.access_key_id && bedrock.secret_access_key && bedrock.region),
    vertex_api_key_set: Boolean(vertex.api_key),
    vertex_service_account_set: Boolean(vertex.client_email && vertex.private_key),
    configuration_error: configurationError,
    default_primary: defaultPrimary,
    default_fallback: defaultFallback,
  };
}

function currentProvider(tenantId: string, flow?: LlmFlow): LlmProviderKind {
  const detected = detectConfiguredProvider({ tenantId });
  if (detected !== "unconfigured") return detected;
  if (flow) {
    const override = detectConfiguredProvider({
      providerEnvVar: `${flowEnvKey(flow)}_LLM_PROVIDER`,
      tenantId,
    });
    if (override !== "unconfigured") return override;
  }
  throw new LlmAccessMissing(validateProviderSetup(tenantId).message);
}

function currentFallbackProvider(
  primaryProvider: LlmProviderKind,
  tenantId?: string,
): LlmProviderKind {
  const detected = detectConfiguredProvider({
    providerEnvVar: "LLM_FALLBACK_PROVIDER",
    ...(tenantId ? { tenantId } : {}),
  });
  return detected === "unconfigured" ? primaryProvider : detected;
}

const FLOW_MODEL_ROLES: Partial<Record<LlmFlow, AiModelRole>> = {
  converse: "chat",
  suggest_next: "chat",
  generate: "authoring",
  tool_repair: "authoring",
  discover: "authoring",
  workflow_step: "background",
  extract: "background",
  catalog_describe: "background",
  personal_notes: "summarize",
  repair: "authoring",
  critic_authoring: "judge",
  judge: "judge",
  summarize: "summarize",
};

export async function resolveModelRoute(
  tenant_id: string,
  exec?: Executor,
  flow?: LlmFlow,
): Promise<ModelRoute> {
  const db = exec ?? getDb();

  const tenantRows = await db
    .select({ id: tenants.id })
    .from(tenants)
    .where(and(eq(tenants.id, tenant_id)))
    .limit(1);
  const tenant = tenantRows[0];
  const role = flow && FLOW_MODEL_ROLES[flow];
  if (tenant && role) {
    const assigned = await namedModelRoute(db, tenant_id, role);
    if (assigned) return assigned;
    if (role !== "chat") {
      const inherited = await namedModelRoute(db, tenant_id, "chat");
      if (inherited) return inherited;
    }
  }

  let cfgModel: string | undefined;
  let cfgFallback: string | undefined;
  try {
    const cfg = getConfig(tenant_id).llm;
    if (cfg.model) cfgModel = cfg.model;
    if (cfg.fallback_model) cfgFallback = cfg.fallback_model;
  } catch {}
  const provider = currentProvider(tenant_id, flow);
  const fallback_provider = currentFallbackProvider(provider, tenant_id);
  const primary = modelForProvider(provider, cfgModel, "primary", tenant_id) ?? "";
  const fallback =
    modelForProvider(fallback_provider, cfgFallback, "fallback", tenant_id) ??
    (fallback_provider === provider ? primary : "");

  return withSettingsFallbackAccess(db, {
    tenant_id,
    primary,
    fallback,
    provider,
    fallback_provider,
    context_cap: contextCapFor(primary),
  });
}

export async function chatModelAllowed(
  db: Executor,
  tenantId: string,
  model: string,
): Promise<boolean> {
  return routeOffersModel(await resolveModelRoute(tenantId, db, "converse"), model);
}

function flowEnvKey(flow: LlmFlow): string {
  return flow.toUpperCase();
}

const ELEVATED_FLOWS: ReadonlySet<LlmFlow> = new Set(["judge", "generate"]);

export function applyFlowModelElevation(route: ModelRoute, flow: LlmFlow): ModelRoute {
  if (route.targets || !ELEVATED_FLOWS.has(flow)) return route;
  if (!route.fallback || route.fallback === route.primary) return route;
  const { connection_id, fallback_connection_id, ...rest } = route;
  return {
    ...rest,
    primary: route.fallback,
    provider: route.fallback_provider,
    fallback: route.primary,
    fallback_provider: route.provider,
    context_cap: contextCapFor(route.fallback),
    ...(fallback_connection_id ? { connection_id: fallback_connection_id } : {}),
    ...(connection_id ? { fallback_connection_id: connection_id } : {}),
  };
}

export function applyFlowEnvOverrides(route: ModelRoute, flow: LlmFlow): ModelRoute {
  if (route.targets) return route;
  const key = flowEnvKey(flow);
  const providerEnvVar = `${key}_LLM_PROVIDER`;
  const modelEnvVar = `${key}_MODEL`;
  const providerDetected = detectConfiguredProvider({
    providerEnvVar,
    tenantId: route.tenant_id,
  });
  const modelOverride = readLlmSetting(modelEnvVar, route.tenant_id);
  if (providerDetected === "unconfigured" && !modelOverride) return route;
  const provider = providerDetected === "unconfigured" ? route.provider : providerDetected;
  const nextPrimary =
    provider === route.provider
      ? (modelOverride ?? route.primary)
      : (modelForProvider(provider, modelOverride, "primary", route.tenant_id) ?? route.primary);
  const { connection_id, ...rest } = route;
  return {
    ...rest,
    primary: nextPrimary,
    provider,
    context_cap: contextCapFor(nextPrimary),
    ...(connection_id && provider === route.provider ? { connection_id } : {}),
  };
}

interface InvokeParams<T = unknown> {
  flow: LlmFlow;
  tenant_id: string;
  user_turns: UserTurn[];
  retrieval_query?: string;
  connector_id?: string;
  connector_ids?: string[];
  guidance_skill_slugs?: string[];
  domains?: string[];
  workflow_id?: string;
  prior_failures?: Parameters<typeof assembleContext>[0]["prior_failures"];
  user_memory?: string;
  system?: string;
  max_output_tokens?: number;
  schema?: ZodType<T>;
  output_json_schema?: Record<string, unknown>;
  telemetry_metadata?: Record<string, string | number | boolean>;
  principal?: ResolvedPrincipal | null;
  route?: ModelRoute;
  signal?: AbortSignal;
}

interface InvokeResult<T = unknown> {
  object?: T;
  text: string;
  model_used: string;
  fell_back: boolean;
  route: ModelRoute;
  assembled: AssembledContext;
  usage: {
    input_tokens: number;
    output_tokens: number;
    cache_read_tokens: number;
    cache_creation_tokens: number;
  };
}

export function mapProviderError(err: unknown): LlmProviderError {
  if (
    err instanceof LlmGenerationAborted ||
    err instanceof LlmOutputTruncated ||
    err instanceof LlmOutputUnreadable
  )
    return err;
  const msg = err instanceof Error ? err.message : String(err);
  return new LlmProviderError(llmProviderErrorKind(err), msg);
}

export async function invoke<T = unknown>(
  params: InvokeParams<T>,
  exec?: Executor,
): Promise<InvokeResult<T>> {
  const invokeFields: Record<string, unknown> = { flow: params.flow, model: null };
  return instrument({
    module: "llm",
    action: "invoke",
    fields: invokeFields,
    fn: () => invokeInner<T>(params, exec, invokeFields),
  });
}

async function invokeInner<T = unknown>(
  params: InvokeParams<T>,
  exec: Executor | undefined,
  invokeFields: Record<string, unknown>,
): Promise<InvokeResult<T>> {
  const db = exec ?? getDb();
  const base_route = params.route ?? (await resolveModelRoute(params.tenant_id, db, params.flow));
  const route = applyFlowEnvOverrides(
    applyFlowModelElevation(base_route, params.flow),
    params.flow,
  );
  invokeFields.model = route.primary;
  log.llm.route.resolved({
    model_id: route.primary,
    fallback: route.fallback,
    provider: route.provider,
    tenant_id: params.tenant_id,
    flow: params.flow,
  });

  const assembleParams: Parameters<typeof assembleContext>[0] = {
    tenant_id: params.tenant_id,
    flow: params.flow,
    user_turns: params.user_turns,
    max_tokens: route.context_cap,
    model: route.primary,
  };
  if (params.connector_id) assembleParams.connector_id = params.connector_id;
  if (params.connector_ids?.length) assembleParams.connector_ids = params.connector_ids;
  if (params.guidance_skill_slugs?.length)
    assembleParams.guidance_skill_slugs = params.guidance_skill_slugs;
  if (params.domains?.length) assembleParams.domains = params.domains;
  if (params.workflow_id) assembleParams.workflow_id = params.workflow_id;
  if (params.retrieval_query) assembleParams.retrieval_query = params.retrieval_query;
  if (params.prior_failures) assembleParams.prior_failures = params.prior_failures;
  if (params.user_memory !== undefined) assembleParams.user_memory = params.user_memory;
  if (params.system !== undefined) assembleParams.system = params.system;
  const { assembled, eligible } = await instrument({
    module: "llm",
    action: "context.assemble",
    memory: true,
    fields: { flow: params.flow },
    fn: () => assembleForRoute(assembleParams, route, db),
  });

  const actor = actorFields(params.principal);
  const estimated = assembled.prompt.token_counts.total + (params.max_output_tokens ?? 1024);
  try {
    const verdict = await checkAndDecrement(params.tenant_id, estimated, db);
    if (!verdict.ok) {
      throw new LlmSpendLimitReached(undefined, {
        used: verdict.used,
        projected_tokens: verdict.projected_tokens,
        ...(verdict.spend ?? {}),
      });
    }
  } catch (err) {
    if (err instanceof LlmSpendLimitReached) {
      await recordUsage(
        {
          tenant_id: params.tenant_id,
          flow: params.flow,
          model: eligible.primary,
          prompt_tokens: assembled.prompt.token_counts.total,
          completion_tokens: 0,
          latency_ms: 0,
          result: "quota_exhausted",
          error: "llm_spend_limit_reached",
          ...actor,
        },
        db,
      );
      recordLlmSpendLimitReached({ tenant_id: params.tenant_id });
    }
    throw err;
  }

  const start = Date.now();
  const result =
    route.provider === "mock"
      ? await dispatchMock<T>(params, route, assembled, start, db)
      : await dispatchReal<T>(params, eligible, assembled, start, db, route);
  invokeFields.model = result.model_used;
  return result;
}

async function assembleForRoute(
  input: Parameters<typeof assembleContext>[0],
  route: ModelRoute,
  db: Executor,
) {
  let eligible = route;
  for (;;) {
    const cap = Math.min(eligible.context_cap, contextCapFor(eligible.primary));
    try {
      const assembled = await assembleContext(
        { ...input, model: eligible.primary, max_tokens: cap },
        db,
      );
      return { assembled, eligible };
    } catch (error) {
      if (!(error instanceof LlmContextTooLarge) || !eligible.targets) throw error;
      const larger = eligible.targets.filter(
        (target) => Math.min(target.context_cap ?? Infinity, contextCapFor(target.model)) > cap,
      );
      const next = routeForTargets(route.tenant_id, larger);
      if (!next || larger.length === eligible.targets.length) throw error;
      eligible = next;
    }
  }
}

async function dispatchMock<T>(
  params: InvokeParams<T>,
  route: ModelRoute,
  assembled: AssembledContext,
  start: number,
  db: Executor,
): Promise<InvokeResult<T>> {
  assertMockProviderAllowed();
  const mock = getMockProvider();
  const flatSystem = [assembled.blocks.stable, assembled.blocks.volatile]
    .filter((s) => s.length > 0)
    .join("\n\n");
  const mockPrompt = {
    ...assembled.prompt,
    system: flatSystem,
  };

  let fell_back = false;
  let res: MockResult<T>;
  try {
    res = mock.call<T>({
      flow: params.flow,
      model: route.primary,
      prompt: mockPrompt,
    });
  } catch (err) {
    if (!(err instanceof LlmProviderError)) throw err;
    await recordUsage(
      {
        tenant_id: params.tenant_id,
        flow: params.flow,
        model: route.primary,
        prompt_tokens: assembled.prompt.token_counts.total,
        completion_tokens: 0,
        latency_ms: Date.now() - start,
        result: usageResultOf(err),
        error: err.message,
        ...actorFields(params.principal),
      },
      db,
    );
    if (shouldFallBack(err, route.provider, route.fallback_provider)) {
      fell_back = true;
      logger.warn({
        module: "llm",
        action: "fallback.triggered",
        msg: "llm fallback engaged",
        flow: params.flow,
        primary: route.primary,
        fallback: route.fallback,
        kind: err.kind,
      });
      res = mock.call<T>({
        flow: params.flow,
        model: route.fallback,
        prompt: mockPrompt,
      });
    } else {
      throw err;
    }
  }
  const latency = Date.now() - start;
  const modelUsed = fell_back ? route.fallback : route.primary;
  const providerUsed = fell_back ? route.fallback_provider : route.provider;
  await recordUsage(
    {
      tenant_id: params.tenant_id,
      flow: params.flow,
      model: modelUsed,
      prompt_tokens: res.prompt_tokens,
      completion_tokens: res.completion_tokens,
      latency_ms: latency,
      result: "success",
      ...actorFields(params.principal),
      ...usageAttribution(params.telemetry_metadata),
    },
    db,
  );
  recordLlmTokens({
    tenant_id: params.tenant_id,
    model: modelUsed,
    flow: params.flow,
    prompt_tokens: res.prompt_tokens,
    completion_tokens: res.completion_tokens,
  });
  recordLlmCallDuration({
    provider: providerUsed,
    model: modelUsed,
    flow: params.flow,
    duration_ms: latency,
  });
  recordLlmCacheUsage({
    tenant_id: params.tenant_id,
    model: modelUsed,
    flow: params.flow,
    prompt_tokens: res.prompt_tokens,
    cache_read_tokens: res.cache_read_tokens ?? 0,
    cache_creation_tokens: res.cache_creation_tokens ?? 0,
  });
  audit(
    {
      tenant_id: params.tenant_id,
      actor_type: "system",
      action: AuditAction.LLM_INVOCATION,
      resource_type: "llm",
      result: "success",
      metadata: {
        model: modelUsed,
        provider: providerUsed,
        flow: params.flow,
        prompt_tokens: res.prompt_tokens,
        completion_tokens: res.completion_tokens,
        cache_read_tokens: res.cache_read_tokens ?? 0,
        fell_back,
        latency_ms: latency,
      },
    },
    db,
  );
  return {
    ...(res.object !== undefined ? { object: res.object } : {}),
    text: res.text,
    model_used: modelUsed,
    fell_back,
    route,
    assembled,
    usage: {
      input_tokens: res.prompt_tokens,
      output_tokens: res.completion_tokens,
      cache_read_tokens: res.cache_read_tokens ?? 0,
      cache_creation_tokens: res.cache_creation_tokens ?? 0,
    },
  };
}

export function sdkModelForRoute(
  db: Executor | undefined,
  route: ModelRoute,
  primary = route.primary,
  onAttemptFailure?: ModelAttemptFailure,
) {
  const select = (target: ModelRouteTarget): ModelInitOptions => ({
    ...(db ? { exec: db } : {}),
    tenantId: route.tenant_id,
    providerOverride: target.provider,
    modelOverride: target.model,
    defaultModel: target.model,
    ...(target.connection_id ? { connectionId: target.connection_id } : {}),
  });
  const [first, ...rest] = route.targets ?? [
    {
      model: primary,
      provider: route.provider,
      ...(route.connection_id ? { connection_id: route.connection_id } : {}),
    },
    ...(route.fallback
      ? [
          {
            model: route.fallback,
            provider: route.fallback_provider,
            ...(route.fallback_connection_id
              ? { connection_id: route.fallback_connection_id }
              : {}),
          },
        ]
      : []),
  ];
  if (!first) throw new LlmAccessMissing();
  return new AiSdkModel({ ...select(first), fallback: rest.map(select), onAttemptFailure });
}

export function dispatchCacheHints(
  route: Pick<ModelRoute, "provider" | "primary" | "tenant_id">,
  flow: LlmFlow,
  blocks: CacheBlocks,
): { systemMessages: CacheSystemMessage[]; promptCacheKey?: string } {
  const cacheSupported = promptCacheSupported(route.provider, route.primary);
  const systemMessages = toSystemMessages(blocks, {
    enabled: cacheSupported,
    ttl: "1h",
    openaiBreakpoint: openaiPromptCacheBreakpointSupported(route.provider, route.primary),
  });
  if (cacheSupported || route.provider !== "openai") return { systemMessages };
  return { systemMessages, promptCacheKey: promptCacheKeyForFlow(route.tenant_id, flow) };
}

async function dispatchReal<T>(
  params: InvokeParams<T>,
  route: ModelRoute,
  assembled: AssembledContext,
  start: number,
  db: Executor,
  requestedRoute: ModelRoute,
): Promise<InvokeResult<T>> {
  const { systemMessages, promptCacheKey } = dispatchCacheHints(
    route,
    params.flow,
    assembled.blocks,
  );
  const userMessages: SubkitLlmMessage[] = assembled.prompt.messages.map((m) => ({
    role: m.role as "user" | "assistant" | "system" | "tool",
    content: m.content_parts ?? m.content,
  }));

  const messages: SubkitLlmMessage[] = [...systemMessages, ...userMessages];

  const telemetryMeta = {
    tenant_id: params.tenant_id,
    flow: params.flow,
    ...(params.telemetry_metadata ?? {}),
  };

  let terminalFailureRecorded = false;
  const recordFailure = async (
    model: string,
    connectionId: string | undefined,
    error: unknown,
    latency: number,
    metered?: Parameters<ModelAttemptFailure>[3],
  ) => {
    await recordUsage(
      {
        tenant_id: params.tenant_id,
        flow: params.flow,
        model,
        connection_id: connectionId,
        connection_cost: metered?.connection_cost,
        prompt_tokens: metered?.usage.input_tokens ?? assembled.prompt.token_counts.total,
        completion_tokens: metered?.usage.output_tokens ?? 0,
        cache_read_tokens: metered?.usage.cache_read_tokens ?? 0,
        cache_creation_tokens: metered?.usage.cache_creation_tokens ?? 0,
        latency_ms: latency,
        result: usageResultOf(error),
        error: error instanceof Error ? error.message : String(error),
        ...actorFields(params.principal),
        ...usageAttribution(telemetryMeta),
      },
      db,
    );
  };
  const model = sdkModelForRoute(
    db,
    route,
    route.primary,
    async (target, error, terminal, metered) => {
      await recordFailure(
        target.modelId,
        target.connectionId,
        error,
        terminal ? Date.now() - start : 0,
        metered,
      );
      terminalFailureRecorded = terminal;
    },
  );
  let text = "";
  let object: T | undefined;
  let usage = {
    input_tokens: 0,
    output_tokens: 0,
    cache_read_tokens: 0,
    cache_creation_tokens: 0,
  };
  let answeredBy: SubkitLlmAnsweredBy = { model_used: route.primary, fell_back: false };

  try {
    const objectSchema = params.schema ? zodToJson(params.schema) : params.output_json_schema;
    if (objectSchema) {
      const r = await model.generateObject<T>({
        messages,
        schema: objectSchema,
        temperature: 0,
        metadata: telemetryMeta,
        ...(params.max_output_tokens !== undefined
          ? { maxOutputTokens: params.max_output_tokens }
          : {}),
        ...(params.signal ? { signal: params.signal } : {}),
        ...(promptCacheKey ? { promptCacheKey } : {}),
      });
      usage = r.usage;
      answeredBy = r;
      if (r.success) {
        object = r.response as T;
        text = JSON.stringify(object);
      } else if (r.abort) {
        throw new LlmGenerationAborted(r.abort);
      } else if (r.finish_reason === "length") {
        throw new LlmOutputTruncated(usage.output_tokens, params.max_output_tokens ?? null);
      } else if (r.no_object) {
        throw new LlmOutputUnreadable(r.finish_reason ?? null);
      } else {
        throw new LlmProviderError("other", String(r.response));
      }
    } else {
      const r = await model.generateText(messages, {
        temperature: 0,
        metadata: telemetryMeta,
        ...(params.max_output_tokens !== undefined
          ? { maxOutputTokens: params.max_output_tokens }
          : {}),
        ...(params.signal ? { signal: params.signal } : {}),
        ...(promptCacheKey ? { promptCacheKey } : {}),
      });
      usage = r.usage;
      answeredBy = r;
      text = r.response;
      if (params.flow !== "converse") {
        const extracted = extractJson<T>(text);
        if (extracted !== undefined) object = extracted;
      }
    }
  } catch (err) {
    const mapped = mapProviderError(err);
    if (!terminalFailureRecorded)
      await recordFailure(
        answeredBy.model_used,
        answeredBy.connection_id ?? route.targets?.[0]?.connection_id ?? route.connection_id,
        err,
        Date.now() - start,
        { usage, connection_cost: answeredBy.connection_cost },
      );
    throw mapped;
  }

  const latency = Date.now() - start;
  const modelUsed = answeredBy.model_used;
  const fell_back =
    answeredBy.fell_back ||
    requestedRoute.primary !== route.primary ||
    requestedRoute.targets?.[0]?.connection_id !== route.targets?.[0]?.connection_id;
  const providerUsed =
    answeredBy.provider_used ?? (answeredBy.fell_back ? route.fallback_provider : route.provider);

  await account(
    {
      tenant_id: params.tenant_id,
      metadata: telemetryMeta,
      model: modelUsed,
      usage,
      connection_id: answeredBy.connection_id,
      connection_cost: answeredBy.connection_cost,
      latency_ms: latency,
      result: "success",
      estimated_prompt_tokens: assembled.prompt.token_counts.total,
      ...actorFields(params.principal),
    },
    db,
  );
  recordLlmTokens({
    tenant_id: params.tenant_id,
    model: modelUsed,
    flow: params.flow,
    prompt_tokens: usage.input_tokens,
    completion_tokens: usage.output_tokens,
  });
  recordLlmCallDuration({
    provider: providerUsed,
    model: modelUsed,
    flow: params.flow,
    duration_ms: latency,
  });
  recordLlmCacheUsage({
    tenant_id: params.tenant_id,
    model: modelUsed,
    flow: params.flow,
    prompt_tokens: usage.input_tokens,
    cache_read_tokens: usage.cache_read_tokens,
    cache_creation_tokens: usage.cache_creation_tokens,
  });
  audit(
    {
      tenant_id: params.tenant_id,
      actor_type: "system",
      action: AuditAction.LLM_INVOCATION,
      resource_type: "llm",
      result: "success",
      metadata: {
        model: modelUsed,
        provider: providerUsed,
        flow: params.flow,
        prompt_tokens: usage.input_tokens,
        completion_tokens: usage.output_tokens,
        cache_read_tokens: usage.cache_read_tokens,
        fell_back,
        latency_ms: latency,
      },
    },
    db,
  );

  return {
    ...(object !== undefined ? { object } : {}),
    text,
    model_used: modelUsed,
    fell_back,
    route: requestedRoute,
    assembled,
    usage,
  };
}

function extractJson<T>(text: string): T | undefined {
  const direct = safeParseJson<T>(text);
  if (direct !== undefined) return direct;

  const fenceMatch = text.match(/```(?:json)?\s*\n([\s\S]*?)\n```/);
  if (fenceMatch?.[1]) {
    const fenced = safeParseJson<T>(fenceMatch[1]);
    if (fenced !== undefined) return fenced;
  }

  const braceStart = text.indexOf("{");
  const bracketStart = text.indexOf("[");
  const start =
    braceStart >= 0 && (bracketStart < 0 || braceStart < bracketStart) ? braceStart : bracketStart;
  if (start >= 0) {
    const open = text[start];
    const close = open === "{" ? "}" : "]";
    const end = text.lastIndexOf(close);
    if (end > start) {
      const sliced = safeParseJson<T>(text.slice(start, end + 1));
      if (sliced !== undefined) return sliced;
    }
  }
  return undefined;
}
