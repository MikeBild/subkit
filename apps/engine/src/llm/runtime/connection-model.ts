import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { suggestedModelRoles } from "@shared/llm-providers.ts";
import { type LanguageModel, streamText } from "ai";
import type { Executor } from "../../db/index.ts";
import { checkAndDecrement, recordUsage } from "../accounting/budget.ts";
import { LlmAccessMissing } from "../errors.ts";
import { isCatalogModelProvider, RECOMMENDED_MODELS } from "../model-catalog-view.ts";
import {
  type ConnectionActor,
  createAiConnection,
  type NewAiConnection,
  readAiConnectionForRuntime,
  saveAiConnectionTest,
} from "../persistence/connections.ts";
import {
  AI_CONNECTION_CHECK_MESSAGES,
  type AiConnectionCheckFailure,
  type AiConnectionSuggestion,
  connectionCheckFailure,
  smallerConnectionModel,
  suggestionFor,
} from "./connection-check.ts";
import { fetchConnectionModelCatalog } from "./connection-model-catalog.ts";
import {
  connectionQuote,
  costOfConnectionCalls,
  loadConnectionQuote,
} from "./connection-pricing.ts";
import {
  type AiRuntimeConnection,
  aiConnectionEndpoint,
  fetchAiConnection,
} from "./connection-transport.ts";
import { connectionOpenAiWireApi, openAiLanguageModel } from "./openai-language-model.ts";
import { modelTenantContext } from "./operator-key-guard.ts";

export function connectionModel(
  db: Executor,
  tenantId: string,
  connection: AiRuntimeConnection,
  modelId: string,
) {
  const endpoint = aiConnectionEndpoint(connection);
  if (!endpoint) return null;
  const { baseURL, dialect } = endpoint;
  const origin = new URL(baseURL).origin;
  const transport = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.origin !== origin) throw new Error("The model request left the configured server.");
    const headers = new Headers(request.headers);
    for (const name of ["authorization", "x-api-key", "x-goog-api-key"]) {
      const value = endpoint.headers.get(name);
      if (value === null) headers.delete(name);
    }
    for (const [name, value] of endpoint.headers) {
      if (name !== "accept") headers.set(name, value);
    }
    return fetchAiConnection(
      db,
      tenantId,
      url,
      {
        method: request.method,
        headers,
        signal: request.signal,
        body: request.body,
      },
      fetch,
      connection.transport,
    );
  };
  const options = {
    baseURL,
    apiKey: connection.key ?? "local-model-server",
    fetch: Object.assign(transport, { preconnect: () => {} }),
  };
  if (dialect === "anthropic")
    return { language: createAnthropic(options)(modelId), embedding: null, transcription: null };
  if (dialect === "gemini") {
    const provider = createGoogleGenerativeAI(options);
    return {
      language: provider(modelId),
      embedding: provider.embedding(modelId),
      transcription: provider.transcription(modelId),
    };
  }
  const provider = createOpenAI(options);
  return {
    language: openAiLanguageModel(
      provider,
      options,
      modelId,
      connectionOpenAiWireApi(connection.kind),
    ),
    embedding: provider.embedding(modelId),
    transcription: dialect === "openai" ? provider.transcription(modelId) : null,
  };
}

export async function loadConnectionLanguageModel(
  db: Executor,
  tenantId: string,
  id: string,
  modelId: string,
) {
  modelTenantContext(tenantId);
  const connection = await readAiConnectionForRuntime(db, tenantId, id);
  if (!connection) throw new LlmAccessMissing("The assigned AI connection is no longer available.");
  const model = connectionModel(db, tenantId, connection, modelId);
  if (!model)
    throw new LlmAccessMissing("The assigned connection does not support text generation.");
  const quote = await loadConnectionQuote(db, tenantId, connection, modelId);
  return { model: model.language, quote, kind: connection.kind, baseUrl: connection.baseUrl };
}

export async function probeStreamingModel(
  model: LanguageModel,
  maxOutputTokens: number,
  signal: AbortSignal,
) {
  const result = streamText({
    model,
    maxOutputTokens,
    maxRetries: 0,
    abortSignal: signal,
    prompt: "Reply with OK.",
    onError: ({ error }) => error,
  });
  let passed = false;
  for await (const part of result.fullStream) {
    if (part.type === "error") throw part.error;
    if (part.type === "text-delta" && part.text.trim()) passed = true;
  }
  return { passed, usage: await result.totalUsage };
}

export type AiConnectionCheckDetails = AiConnectionCheckFailure & Partial<AiConnectionSuggestion>;

export class AiConnectionProbeFailed extends Error {
  constructor(
    message: string,
    readonly check?: AiConnectionCheckDetails,
  ) {
    super(message);
  }
}

export class AiConnectionKeyRejected extends AiConnectionProbeFailed {}

export function connectionCheckError(check: AiConnectionCheckDetails): AiConnectionProbeFailed {
  const message = AI_CONNECTION_CHECK_MESSAGES[check.code];
  return check.code === "ai_connection_key_rejected"
    ? new AiConnectionKeyRejected(message, check)
    : new AiConnectionProbeFailed(message, check);
}

export const CONNECTION_CHECK_TIMEOUT_MS = 20_000;
const CHECK_OUTPUT_TOKENS = 32;

export type ConnectionModelCheck =
  | { ok: true; usage: Awaited<ReturnType<typeof probeStreamingModel>>["usage"] | null }
  | ({ ok: false } & AiConnectionCheckFailure);

export async function runConnectionModelCheck(
  db: Executor,
  tenantId: string,
  connection: AiRuntimeConnection,
  model: string,
  timeoutMs: number = CONNECTION_CHECK_TIMEOUT_MS,
): Promise<ConnectionModelCheck> {
  const models = connectionModel(db, tenantId, connection, model);
  if (!models)
    return {
      ok: false,
      code: "ai_connection_model_refused",
      reason: "This connection does not support text generation.",
    };
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    const result = await probeStreamingModel(models.language, CHECK_OUTPUT_TOKENS, signal);
    if (!result.passed)
      return { ok: false, code: "ai_connection_model_refused", reason: "The model sent no text." };
    return { ok: true, usage: result.usage };
  } catch (error) {
    const failure = connectionCheckFailure(error, {
      timedOut: signal.aborted,
      timeoutMs,
      secrets: [connection.key],
    });
    return failure ? { ok: false, ...failure } : { ok: true, usage: null };
  }
}

export async function suggestConnectionModel(
  db: Executor,
  tenantId: string,
  connection: AiRuntimeConnection,
  selected: string,
  timeoutMs: number = CONNECTION_CHECK_TIMEOUT_MS,
): Promise<AiConnectionSuggestion | null> {
  let catalog: Awaited<ReturnType<typeof fetchConnectionModelCatalog>> | null;
  try {
    catalog = await fetchConnectionModelCatalog(db, tenantId, connection);
  } catch {
    return null;
  }
  if (catalog?.status !== "ok") return null;
  const candidate = smallerConnectionModel({
    kind: connection.kind,
    selected,
    models: catalog.models,
    outputPrice: (model) =>
      connectionQuote(tenantId, model, connection, null)?.rate.output_per_mtok ?? null,
  });
  if (!candidate) return null;
  if (!(await checkAndDecrement(tenantId, CHECK_OUTPUT_TOKENS + 16, db)).ok) return null;
  const check = await runConnectionModelCheck(db, tenantId, connection, candidate, timeoutMs);
  return check.ok ? suggestionFor(candidate) : null;
}

export async function checkConnectionModelWithSuggestion(
  db: Executor,
  tenantId: string,
  connection: AiRuntimeConnection,
  model: string,
  timeoutMs: number = CONNECTION_CHECK_TIMEOUT_MS,
): Promise<ConnectionModelCheck | ({ ok: false } & AiConnectionCheckDetails)> {
  const check = await runConnectionModelCheck(db, tenantId, connection, model, timeoutMs);
  if (check.ok || check.code === "ai_connection_key_rejected") return check;
  const suggestion = await suggestConnectionModel(db, tenantId, connection, model);
  return suggestion ? { ...check, ...suggestion } : check;
}

export class AiConnectionModelSelectionRequired extends Error {
  constructor(
    readonly models: readonly string[],
    readonly manualModel: boolean,
  ) {
    super("Choose a model before saving this AI connection.");
  }
}

function preferredCatalogModel(connection: AiRuntimeConnection, models: readonly string[]) {
  if (models.length === 1) return models[0];
  const candidate = isCatalogModelProvider(connection.kind) && RECOMMENDED_MODELS[connection.kind];
  return candidate && models.includes(candidate) ? candidate : undefined;
}

export function createVerifiedAiConnection(
  db: Executor,
  actor: ConnectionActor,
  input: NewAiConnection,
  model?: string,
  auditNote: Readonly<Record<string, unknown>> = {},
) {
  return db.transaction(async (tx) => {
    const saved = await createAiConnection(tx, actor, input);
    if (!saved) return null;
    const connection = await readAiConnectionForRuntime(tx, actor.tenant_id, saved.id);
    if (!connection) throw new Error("New AI connection disappeared");
    if (connection.policyRefusal) throw new AiConnectionProbeFailed(connection.policyRefusal);
    let selectedModel = model;
    if (!selectedModel) {
      const catalog = await fetchConnectionModelCatalog(tx, actor.tenant_id, connection);
      if (catalog.status === "key_rejected")
        throw connectionCheckError({
          code: "ai_connection_key_rejected",
          reason: "The server rejected the API key when listing its models.",
        });
      if (catalog.status !== "ok") throw new AiConnectionModelSelectionRequired([], true);
      selectedModel = preferredCatalogModel(connection, catalog.models);
      if (!selectedModel) throw new AiConnectionModelSelectionRequired(catalog.models, false);
    }
    const maxOutputTokens = CHECK_OUTPUT_TOKENS;
    if (!(await checkAndDecrement(actor.tenant_id, maxOutputTokens + 16, tx)).ok)
      throw new AiConnectionProbeFailed("The workspace AI spend limit has been reached.");
    const started = performance.now();
    const result = await checkConnectionModelWithSuggestion(
      tx,
      actor.tenant_id,
      connection,
      selectedModel,
    );
    if (!result.ok) {
      const { ok: _ok, ...check } = result;
      throw connectionCheckError(check);
    }
    const usage = result.usage;
    const tokens = {
      prompt_tokens: usage?.inputTokens ?? 0,
      completion_tokens: usage?.outputTokens ?? 0,
      cache_read_tokens: usage?.inputTokenDetails?.cacheReadTokens ?? 0,
      cache_creation_tokens: usage?.inputTokenDetails?.cacheWriteTokens ?? 0,
    };
    const quote = await loadConnectionQuote(tx, actor.tenant_id, connection, selectedModel);
    if (usage)
      await recordUsage(
        {
          tenant_id: actor.tenant_id,
          model: selectedModel,
          connection_id: saved.id,
          flow: "capability_test",
          user_id: actor.actor_id,
          ...(actor.actor_type === "unknown" ? {} : { actor_type: actor.actor_type }),
          result: "success",
          latency_ms: Math.round(performance.now() - started),
          connection_cost: costOfConnectionCalls(quote, [tokens]),
          ...tokens,
          prompt_tokens: tokens.prompt_tokens ?? 0,
          completion_tokens: tokens.completion_tokens ?? 0,
        },
        tx,
      );
    const results = { streaming: true };
    const verified = await saveAiConnectionTest(
      tx,
      actor.tenant_id,
      saved.id,
      connection,
      {
        model: selectedModel,
        checks: ["streaming"],
        context_tokens: null,
        estimated_usd: null,
        max_output_tokens_per_call: maxOutputTokens,
        results,
        suggested_roles: suggestedModelRoles(results),
      },
      { actor_id: actor.actor_id, actor_type: actor.actor_type },
      auditNote,
    );
    if (!verified) throw new Error("New AI connection changed before verification completed");
    return verified;
  });
}
