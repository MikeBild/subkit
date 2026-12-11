import {
  MODEL_CAPABILITY_CHECKS,
  type ModelCapabilityCheck,
  suggestedModelRoles,
} from "@shared/llm-providers.ts";
import {
  APICallError,
  embed,
  generateText,
  type LanguageModelUsage,
  NoObjectGeneratedError,
  Output,
  UnsupportedFunctionalityError,
} from "ai";
import { z } from "zod";
import type { Executor } from "../../db/index.ts";
import { type ActorFields, checkAndDecrement, recordUsage } from "../accounting/index.ts";
import { readAiConnectionForRuntime, saveAiConnectionTest } from "../persistence/connections.ts";
import { connectionModel, probeStreamingModel } from "./connection-model.ts";
import { capabilityContext, fetchConnectionModelCatalog } from "./connection-model-catalog.ts";
import { connectionQuote, costOfConnectionCalls } from "./connection-pricing.ts";
import { PROVIDER_RESPONSE_TIMEOUT_MS } from "./response-timeout.ts";
import { isPingCall, PROBE_MESSAGE } from "./tool-probe.ts";

const OUTPUT_TOKENS = 64;
const ESTIMATED_INPUT_TOKENS = 256;

const Verdict = z.object({ ok: z.boolean() }).strict();
type Check = ModelCapabilityCheck;
type Models = NonNullable<ReturnType<typeof connectionModel>>;

async function checkModel(
  check: Check,
  models: Models,
  signal: AbortSignal,
): Promise<{
  passed: boolean | null;
  input?: number | undefined;
  output?: number | undefined;
  cacheRead?: number | undefined;
  cacheWrite?: number | undefined;
}> {
  const options = {
    model: models.language,
    maxRetries: 0,
    maxOutputTokens: OUTPUT_TOKENS,
    abortSignal: signal,
  };
  const usage = (value: LanguageModelUsage) => ({
    input: value.inputTokens,
    output: value.outputTokens,
    cacheRead: value.inputTokenDetails?.cacheReadTokens,
    cacheWrite: value.inputTokenDetails?.cacheWriteTokens,
  });
  if (check === "streaming") {
    const result = await probeStreamingModel(models.language, OUTPUT_TOKENS, signal);
    return { passed: result.passed, ...usage(result.usage) };
  }
  if (check === "tools") {
    const result = await models.language.doGenerate({
      prompt: [{ role: "user", content: [{ type: "text", text: PROBE_MESSAGE }] }],
      tools: [
        {
          type: "function",
          name: "ping",
          inputSchema: { type: "object", properties: {}, additionalProperties: false },
        },
      ],
      toolChoice: { type: "required" },
      maxOutputTokens: OUTPUT_TOKENS,
      abortSignal: signal,
    });
    const calls = result.content.filter((part) => part.type === "tool-call");
    return {
      passed: calls.length === 1 && isPingCall(calls[0]?.toolName, calls[0]?.input),
      input: result.usage.inputTokens.total,
      output: result.usage.outputTokens.total,
      cacheRead: result.usage.inputTokens.cacheRead,
      cacheWrite: result.usage.inputTokens.cacheWrite,
    };
  }
  if (check === "strict_json") {
    const result = await generateText({
      ...options,
      prompt: "Set the JSON field ok to true.",
      output: Output.object({ schema: Verdict }),
      providerOptions: {
        openai: { strictJsonSchema: true },
        anthropic: { structuredOutputMode: "outputFormat" },
      },
    });
    return { passed: result.output.ok === true, ...usage(result.totalUsage) };
  }
  if (!models.embedding) return { passed: false };
  const result = await embed({
    model: models.embedding,
    value: "test",
    maxRetries: 0,
    abortSignal: signal,
  });
  return {
    passed: result.embedding.length > 0 && result.embedding.every(Number.isFinite),
    input: result.usage.tokens,
    output: 0,
  };
}

export async function testConnectionCapabilities(
  db: Executor,
  tenantId: string,
  id: string,
  model: string,
  approval: { run: boolean; maxUsd?: number | undefined; allowUnknown?: boolean | undefined },
  actor: ActorFields,
  signal?: AbortSignal,
) {
  const connection = await readAiConnectionForRuntime(db, tenantId, id);
  if (!connection) return "missing" as const;
  if (connection.policyRefusal) return "policy_refused" as const;
  const models = connectionModel(db, tenantId, connection, model);
  if (!models) return "unsupported" as const;
  const catalog = await fetchConnectionModelCatalog(db, tenantId, connection, model);
  if (catalog.status === "model_missing") return "model_missing" as const;
  if (catalog.status !== "ok" || !catalog.details) return "catalog_failed" as const;
  const details = catalog.details;
  const checks = MODEL_CAPABILITY_CHECKS.filter(
    (check) =>
      check !== "embeddings" || (models.embedding && details.advertised_embeddings === true),
  );
  const quote = connectionQuote(tenantId, model, connection, details.pricing);
  const estimate = costOfConnectionCalls(quote, [
    {
      prompt_tokens: ESTIMATED_INPUT_TOKENS,
      completion_tokens: OUTPUT_TOKENS,
      cache_read_tokens: 0,
      cache_creation_tokens: 0,
    },
  ]);
  const estimatedUsd = estimate?.currency === "USD" ? checks.length * estimate.amount : null;
  const preview = {
    model,
    checks,
    estimated_usd: estimatedUsd,
    ...(connection.kind === "ollama" ? { model_max_context_tokens: details.context_tokens } : {}),
    max_output_tokens_per_call: OUTPUT_TOKENS,
  };
  const contextTokens = () =>
    capabilityContext(db, tenantId, connection, model, details.context_tokens);
  if (!approval.run)
    return {
      ...preview,
      context_tokens: await contextTokens(),
      results: null,
      suggested_roles: [],
    };
  if (estimatedUsd === null ? !approval.allowUnknown : estimatedUsd > (approval.maxUsd ?? 0))
    return "cost_approval" as const;
  const results: Partial<Record<Check, boolean | null>> = {};
  for (const check of checks) {
    signal?.throwIfAborted();
    const budget = await checkAndDecrement(tenantId, ESTIMATED_INPUT_TOKENS + OUTPUT_TOKENS, db);
    if (!budget.ok) return "budget_exceeded" as const;
    const started = performance.now();
    const timeout = AbortSignal.timeout(PROVIDER_RESPONSE_TIMEOUT_MS);
    let result: Awaited<ReturnType<typeof checkModel>>;
    try {
      result = await checkModel(
        check,
        models,
        signal ? AbortSignal.any([signal, timeout]) : timeout,
      );
    } catch (error) {
      const usage = NoObjectGeneratedError.isInstance(error) ? error.usage : undefined;
      const rejected =
        NoObjectGeneratedError.isInstance(error) ||
        UnsupportedFunctionalityError.isInstance(error) ||
        (APICallError.isInstance(error) && (error.statusCode === 400 || error.statusCode === 422));
      result = {
        passed: rejected ? false : null,
        input: usage?.inputTokens,
        output: usage?.outputTokens,
        cacheRead: usage?.inputTokenDetails?.cacheReadTokens,
        cacheWrite: usage?.inputTokenDetails?.cacheWriteTokens,
      };
    }
    results[check] = result.passed;
    await recordUsage(
      {
        tenant_id: tenantId,
        model,
        flow: "capability_test",
        connection_id: id,
        connection_cost:
          result.passed === true || result.input !== undefined || result.output !== undefined
            ? costOfConnectionCalls(quote, [
                {
                  prompt_tokens: result.input,
                  completion_tokens: result.output,
                  cache_read_tokens: result.cacheRead ?? 0,
                  cache_creation_tokens: result.cacheWrite ?? 0,
                },
              ])
            : null,
        cache_read_tokens: result.cacheRead ?? 0,
        cache_creation_tokens: result.cacheWrite ?? 0,
        ...actor,
        prompt_tokens: result.input ?? 0,
        completion_tokens: result.output ?? 0,
        latency_ms: Math.round(performance.now() - started),
        result:
          result.passed || result.input !== undefined || result.output !== undefined
            ? "success"
            : "error",
      },
      db,
    );
  }
  const suggested_roles = suggestedModelRoles(results);
  const report = { ...preview, context_tokens: await contextTokens(), results, suggested_roles };
  const saved = await saveAiConnectionTest(db, tenantId, id, connection, report, {
    actor_type: actor.actor_type,
    actor_id: actor.user_id,
  });
  return saved ? report : ("changed" as const);
}
