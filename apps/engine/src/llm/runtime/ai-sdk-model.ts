import {
  generateText,
  jsonSchema,
  type LanguageModelUsage,
  type ModelMessage,
  NoObjectGeneratedError,
  NoSuchToolError,
  Output,
  stepCountIs,
  type Tool,
  tool,
} from "ai";
import { logger } from "../../logging/index.ts";
import { recordLlmFallbackInvocation } from "../../observability/instrumentation.ts";
import { instrument } from "../../observability/runtime-telemetry.ts";
import { isTracingActive } from "../../observability/tracing.ts";
import { cacheReadReported } from "../core/cache-reporting.ts";
import { classifyProviderError, shouldFallBack } from "../provider-errors.ts";
import type {
  SubkitLlm,
  SubkitLlmAnsweredBy,
  SubkitLlmMessage,
  SubkitLlmObjectGeneratorInput,
  SubkitLlmObjectResponse,
  SubkitLlmResponse,
  SubkitLlmTelemetryMetadata,
  SubkitLlmToolDefinition,
  SubkitLlmToolWithContext,
  SubkitLlmUsage,
} from "./base-types.ts";
import { costOfConnectionCalls } from "./connection-pricing.ts";
import { maybeWrapForDevtools } from "./devtools-wrap.ts";
import {
  GENERATION_ABORT_INPUT_SCHEMA,
  type GenerationAbort,
  parseGenerationAbort,
} from "./generation-abort.ts";
import {
  detectConfiguredProvider,
  initializeModel,
  type ModelInitOptions,
  ProviderMisconfiguredError,
  providerDefaultModel,
  type ResolvedModel,
} from "./model-init.ts";
import { normalizeSchema, unwrapResult } from "./schema-normalizer.ts";
import { compatibleToolPalette } from "./tool-schema-compatibility.ts";

export const LLM_CALL_TIMEOUT_MS = 90_000;

const MAX_TOOL_LOOP_ATTEMPTS = 8;
const MODEL_CONTEXT_LENGTHS: Record<string, number> = {
  "claude-sonnet-4-5": 200_000,
  "claude-sonnet-4-6": 200_000,
  "claude-haiku-4-5-20251001": 200_000,
  "claude-haiku-4-5": 200_000,
  "claude-opus-4-6": 200_000,
  "claude-opus-4-7": 200_000,
  "claude-opus-4-8": 200_000,
  "gpt-4o": 128_000,
  "gpt-4.1": 1_047_000,
  "gpt-6-luna": 1_050_000,
  "gpt-6.1-terra": 1_050_000,
  "gpt-6.2-sol": 1_050_000,
  "o1-preview": 200_000,
  "o1-mini": 128_000,
};

export function knownContextModelIds(): string[] {
  return Object.keys(MODEL_CONTEXT_LENGTHS);
}

export function isReasoningModel(modelId: string): boolean {
  const bare = modelId.trim().split(/[:/]/).pop() ?? modelId;
  return /^(o\d|gpt-[56])/i.test(bare);
}

function contextLengthFor(modelId: string): number {
  const bare = modelId.includes("/") ? (modelId.split("/").pop() ?? modelId) : modelId;
  return MODEL_CONTEXT_LENGTHS[bare] ?? 128_000;
}

function initialModelId(opts: ModelInitOptions): string {
  const provider = detectConfiguredProvider({
    ...(opts.providerEnvVar ? { providerEnvVar: opts.providerEnvVar } : {}),
    ...(opts.providerOverride ? { providerOverride: opts.providerOverride } : {}),
    ...(opts.tenantId ? { tenantId: opts.tenantId } : {}),
  });
  return providerDefaultModel(provider, "primary", opts.tenantId) ?? "";
}

const DATE_PREFIX = "The current date and time is";

function withCurrentDate(messages: SubkitLlmMessage[]): SubkitLlmMessage[] {
  const already = messages.some(
    (m) => typeof m.content === "string" && m.content.startsWith(DATE_PREFIX),
  );
  if (already) return messages;
  let at = 0;
  while (at < messages.length && messages[at]?.role === "system") at += 1;
  const stamp: SubkitLlmMessage = {
    role: "system",
    content: `${DATE_PREFIX} ${new Date().toISOString()}`,
  };
  return [...messages.slice(0, at), stamp, ...messages.slice(at)];
}

export type ModelAttemptFailure = (
  target: Pick<ResolvedModel, "modelId" | "connectionId">,
  error: unknown,
  terminal: boolean,
  metered?: { usage: SubkitLlmUsage; connection_cost: SubkitLlmAnsweredBy["connection_cost"] },
) => Promise<void>;

interface AiSdkModelOptions extends ModelInitOptions {
  onAttemptFailure?: ModelAttemptFailure | undefined;
  fallback?: ModelInitOptions | ModelInitOptions[];
  maxRetries?: number;
  callTimeoutMs?: number;
  generateTextFn?: typeof generateText;
}

export class LlmCallAbortedError extends Error {
  constructor(timeoutMs: number, callerAborted: boolean) {
    super(
      callerAborted
        ? "llm call aborted (caller signal)"
        : `llm call aborted (timeout ${Math.round(timeoutMs / 1000)}s or caller signal)`,
    );
    this.name = "LlmCallAbortedError";
  }
}

function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const name = (err as { name?: unknown }).name;
  return name === "AbortError" || name === "TimeoutError";
}

type GenerateTextOptions = Parameters<typeof generateText>[0];
type GenerateTextOutcome = Awaited<ReturnType<typeof generateText>>;

export interface AiSdkUsage {
  raw?: unknown;
  inputTokens?: unknown;
  outputTokens?: unknown;
  inputTokenDetails?: { cacheReadTokens?: unknown; cacheWriteTokens?: unknown } | undefined;
}

function tokenCount(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function usageOf(usage: AiSdkUsage | undefined, providerMetadata: unknown): SubkitLlmUsage {
  const cacheRead = tokenCount(usage?.inputTokenDetails?.cacheReadTokens);
  const cacheWrite = tokenCount(usage?.inputTokenDetails?.cacheWriteTokens);
  return {
    input_tokens: Number(usage?.inputTokens ?? 0),
    output_tokens: Number(usage?.outputTokens ?? 0),
    cache_read_tokens: cacheRead || extractCacheRead(providerMetadata),
    cache_creation_tokens: cacheWrite || extractCacheCreation(providerMetadata),
    cache_reported: cacheReadReported(usage) || metadataReportsCache(providerMetadata),
  };
}

function stepCostUsage(step: {
  usage?: LanguageModelUsage | undefined;
  providerMetadata?: unknown;
}) {
  const usage = usageOf(step.usage, step.providerMetadata);
  return {
    prompt_tokens: step.usage?.inputTokens,
    completion_tokens: step.usage?.outputTokens,
    cache_read_tokens: usage.cache_read_tokens,
    cache_creation_tokens: usage.cache_creation_tokens,
  };
}

const fallbackInitNotices = new Set<string>();

export class AiSdkModel implements SubkitLlm {
  public contextLength: number;
  public modelId: string;
  private resolved: ResolvedModel | null = null;
  private readonly fallbacks: ResolvedModel[] = [];
  private readonly opts: AiSdkModelOptions;
  private readonly gt: typeof generateText;
  private initPromise: Promise<void> | null = null;

  constructor(modelIdOrOptions?: string | AiSdkModelOptions) {
    if (typeof modelIdOrOptions === "string") {
      this.opts = { defaultModel: modelIdOrOptions };
    } else {
      this.opts = modelIdOrOptions ?? {};
    }
    this.modelId = this.opts.defaultModel?.trim() || initialModelId(this.opts);
    this.contextLength = contextLengthFor(this.modelId);
    this.gt = this.opts.generateTextFn ?? generateText;
  }

  private async ensureInit(): Promise<ResolvedModel> {
    if (!this.initPromise) {
      this.initPromise = (async () => {
        const initial = await initializeModel(this.opts);
        this.resolved = { ...initial, model: await maybeWrapForDevtools(initial.model) };
        this.modelId = this.resolved.modelId;
        this.contextLength = contextLengthFor(this.modelId);
        const fallback = this.opts.fallback;
        for (const option of Array.isArray(fallback) ? fallback : fallback ? [fallback] : []) {
          try {
            const fb = await initializeModel(option);
            this.fallbacks.push({ ...fb, model: await maybeWrapForDevtools(fb.model) });
          } catch (err) {
            const error = err instanceof Error ? err.message : String(err);
            const notice = `${option.tenantId ?? ""}:${option.providerOverride ?? ""}:${error}`;
            const level = fallbackInitNotices.has(notice) ? "debug" : "warn";
            if (fallbackInitNotices.size >= 512) fallbackInitNotices.clear();
            fallbackInitNotices.add(notice);
            logger[level]({ module: "llm", action: "fallback.init_failed", error });
          }
        }
      })();
    }
    await this.initPromise;
    if (!this.resolved)
      throw new Error("ai-sdk-model: ensureInit returned without a resolved model");
    return this.resolved;
  }

  private async buildExtraTools(
    extras: SubkitLlmToolWithContext[] | undefined,
  ): Promise<Record<string, Tool> | undefined> {
    if (!extras || extras.length === 0) return undefined;
    const tools: Record<string, Tool> = {};
    for (const item of extras) {
      const def = item.toolDefinition;
      if (!("name" in (def as Record<string, unknown>))) {
        Object.assign(tools, def as Record<string, Tool>);
        continue;
      }
      const td = def as SubkitLlmToolDefinition;
      const baseSpec = {
        description: td.description,
        inputSchema: jsonSchema(td.arguments as Parameters<typeof jsonSchema>[0]),
      };
      tools[td.name] = td.execute
        ? tool({
            ...baseSpec,
            execute: async (args: unknown) => td.execute!(args, item.toolContext),
          })
        : tool(baseSpec);
    }
    const palette = await compatibleToolPalette(tools);
    for (const name of palette.omitted)
      logger.warn({
        module: "llm",
        action: "tool.schema_incompatible",
        tool: name,
        msg: "Tool omitted because its input schema is incompatible with the model tool contract",
      });
    return palette.tools;
  }

  private async callWithFallback(params: {
    messages: SubkitLlmMessage[];
    temperature?: number;
    tools?: Record<string, Tool>;
    output?: GenerateTextOptions["output"];
    stopWhen?: GenerateTextOptions["stopWhen"];
    metadata?: SubkitLlmTelemetryMetadata;
    signal?: AbortSignal;
    maxOutputTokens?: number;
    promptCacheKey?: string;
  }): Promise<SubkitLlmAnsweredBy & { result: GenerateTextOutcome }> {
    const primary = await this.ensureInit();
    const timeoutMs = this.opts.callTimeoutMs ?? LLM_CALL_TIMEOUT_MS;
    const isCallerAborted = () => params.signal?.aborted === true;
    const callOpts: GenerateTextOptions = {
      model: primary.model,
      messages: params.messages as ModelMessage[],
      maxRetries: this.opts.maxRetries ?? 0,
      timeout: { totalMs: timeoutMs },
      allowSystemInMessages: true,
    };
    if (params.signal) callOpts.abortSignal = params.signal;
    if (params.tools) callOpts.tools = params.tools;
    if (params.output) {
      callOpts.output = params.output;
      callOpts.providerOptions = {
        anthropic: { structuredOutputMode: "jsonTool" },
        openai: { strictJsonSchema: false },
      };
    }
    if (params.promptCacheKey) {
      const current = callOpts.providerOptions ?? {};
      callOpts.providerOptions = {
        ...current,
        openai: { ...current.openai, promptCacheKey: params.promptCacheKey },
      };
    }
    if (params.stopWhen) callOpts.stopWhen = params.stopWhen;
    if (params.maxOutputTokens !== undefined) callOpts.maxOutputTokens = params.maxOutputTokens;
    if (params.metadata) {
      const rc = params.metadata as Record<string, string | number | boolean>;
      callOpts.runtimeContext = rc;
      callOpts.telemetry = {
        isEnabled: true,
        recordInputs: isTracingActive(),
        recordOutputs: isTracingActive(),
        functionId: String(params.metadata.flow ?? "unknown"),
        includeRuntimeContext: Object.fromEntries(Object.keys(rc).map((k) => [k, true])),
      };
    }
    let executedTool = false;
    callOpts.onToolExecutionStart = () => {
      executedTool = true;
    };
    let firstError: string | undefined;
    let fallbackIndex = 0;
    let current = primary;
    for (;;) {
      const opts = { ...callOpts, model: current.model };
      if (params.temperature !== undefined && !isReasoningModel(current.modelId))
        opts.temperature = params.temperature;
      try {
        const result = await instrument({
          module: "llm",
          action: "model.call",
          fields: { model: current.modelId },
          fn: () => this.gt(opts),
        });
        return {
          result,
          model_used: current.modelId,
          provider_used: current.provider,
          connection_id: current.connectionId,
          ...(current.connectionId
            ? {
                connection_cost: costOfConnectionCalls(
                  current.quote,
                  (result.steps?.length ? result.steps : [result]).map(stepCostUsage),
                ),
              }
            : {}),
          fell_back: fallbackIndex > 0,
          ...(firstError !== undefined ? { primary_error: firstError } : {}),
        };
      } catch (err) {
        const aborted = isAbortError(err) || isCallerAborted();
        const next = this.fallbacks[fallbackIndex];
        const retry =
          !aborted &&
          !executedTool &&
          next &&
          shouldFallBack(
            err,
            current.connectionId ?? current.provider,
            next.connectionId ?? next.provider,
          );
        const metered =
          NoObjectGeneratedError.isInstance(err) && err.usage
            ? {
                usage: usageOf(err.usage, undefined),
                connection_cost: costOfConnectionCalls(current.quote, [
                  stepCostUsage({ usage: err.usage }),
                ]),
              }
            : undefined;
        await this.opts.onAttemptFailure?.(current, err, !retry, metered);
        if (aborted) throw new LlmCallAbortedError(timeoutMs, isCallerAborted());
        if (!retry) throw err;
        const kind = classifyProviderError(err);
        recordLlmFallbackInvocation({ from: current.modelId, to: next.modelId, reason: kind });
        logger.warn({
          module: "llm",
          action: "fallback.triggered",
          kind,
          primary: current.modelId,
          fallback: next.modelId,
        });
        firstError ??= err instanceof Error ? err.message : String(err);
        fallbackIndex += 1;
        current = next;
      }
    }
  }

  async generateText(
    messages: SubkitLlmMessage[],
    opts?: {
      temperature?: number;
      metadata?: SubkitLlmTelemetryMetadata;
      signal?: AbortSignal;
      maxOutputTokens?: number;
      promptCacheKey?: string;
    },
  ): Promise<SubkitLlmResponse> {
    const prepared = withCurrentDate(messages);
    const params: Parameters<typeof this.callWithFallback>[0] = {
      messages: prepared,
      temperature: opts?.temperature ?? 0,
    };
    if (opts?.metadata) params.metadata = opts.metadata;
    if (opts?.signal) params.signal = opts.signal;
    if (opts?.maxOutputTokens !== undefined) params.maxOutputTokens = opts.maxOutputTokens;
    if (opts?.promptCacheKey) params.promptCacheKey = opts.promptCacheKey;
    const { result, ...answeredBy } = await this.callWithFallback(params);
    const newMessages = [
      ...prepared,
      ...((result.response.messages as unknown as SubkitLlmMessage[]) ?? []),
    ];
    return {
      ...answeredBy,
      response: result.text,
      messages: newMessages,
      finish_reason: (result.finishReason ?? "stop") as SubkitLlmResponse["finish_reason"],
      usage: usageOf(result.totalUsage ?? result.usage, result.providerMetadata),
    };
  }

  async generateObject<T>(
    input: SubkitLlmObjectGeneratorInput & {
      metadata?: SubkitLlmTelemetryMetadata;
      promptCacheKey?: string;
    },
  ): Promise<SubkitLlmObjectResponse<T>> {
    const { schema, wrappedInResult } = normalizeSchema(input.schema);
    const output = Output.object({
      schema: jsonSchema(schema as Parameters<typeof jsonSchema>[0]),
    });

    const maxAttempts = input.maxAttempts ?? MAX_TOOL_LOOP_ATTEMPTS;

    const seeded = withCurrentDate(input.messages);
    const cwfParams: Parameters<typeof this.callWithFallback>[0] = {
      messages: seeded,
      output,
      tools: {
        ...((await this.buildExtraTools(input.tools)) ?? {}),
        [ABORT_TOOL_NAME]: abortTool(),
      },
      stopWhen: stepCountIs(maxAttempts),
    };
    cwfParams.temperature = input.temperature ?? 0;
    if (input.metadata) cwfParams.metadata = input.metadata;
    if (input.signal) cwfParams.signal = input.signal;
    if (input.maxOutputTokens !== undefined) cwfParams.maxOutputTokens = input.maxOutputTokens;
    if (input.promptCacheKey) cwfParams.promptCacheKey = input.promptCacheKey;

    let called: Awaited<ReturnType<typeof this.callWithFallback>>;
    try {
      called = await this.callWithFallback(cwfParams);
    } catch (err) {
      if (NoObjectGeneratedError.isInstance(err)) {
        return {
          success: false,
          response: `structured output rejected: ${err.message}`,
          messages: seeded,
          usage: usageOf(err.usage, undefined),
          ...(err.finishReason ? { finish_reason: err.finishReason } : {}),
          no_object: true,
          model_used: this.modelId,
          fell_back: false,
        };
      }
      throw err;
    }
    const { result, ...answeredBy } = called;
    const responseMessages = (result.responseMessages ??
      result.response?.messages ??
      []) as unknown as SubkitLlmMessage[];
    const messages = [...seeded, ...responseMessages];
    const usage = usageOf(result.totalUsage ?? result.usage, result.providerMetadata);
    const steps = result.steps?.length ?? 1;

    const refusal = refusalOf(result.toolCalls);
    if (refusal !== null) {
      logger.warn({
        module: "llm",
        action: "structured.refused",
        msg: "model called the abort tool instead of producing the object",
        model: answeredBy.model_used,
        reason: refusal.reason,
        need_kinds: refusal.needs.map((need) => need.kind),
        steps,
        output_tokens: usage.output_tokens,
      });
      return {
        success: false,
        response: refusal.reason,
        abort: refusal,
        messages,
        usage,
        ...answeredBy,
      };
    }

    if (result.finishReason !== "stop") {
      return {
        success: false,
        response: structuredStopMessage(result, steps, maxAttempts),
        messages,
        usage,
        ...(result.finishReason ? { finish_reason: result.finishReason } : {}),
        ...answeredBy,
      };
    }

    const value = unwrapResult<T>(result.output, wrappedInResult);
    if (value === null || value === undefined) {
      return { success: false, response: "empty_value", messages, usage, ...answeredBy };
    }
    return { success: true, response: value, messages, usage, ...answeredBy };
  }
}

function structuredStopMessage(
  result: Pick<GenerateTextOutcome, "finishReason" | "stoppedBy">,
  steps: number,
  maxAttempts: number,
): string {
  if (result.stoppedBy === "approval") return "Tool execution requires approval";
  if (result.stoppedBy === "tool-without-execute") return "Tool call requires an external result";
  if (
    result.finishReason === "tool-calls" &&
    (result.stoppedBy === "stop-condition" || steps >= maxAttempts)
  )
    return `max_attempts_exceeded after ${steps} tool steps`;
  return `LLM finished abnormally: ${result.finishReason}`;
}

const ABORT_TOOL_NAME = "abort";

function abortTool(): Tool {
  return tool({
    description:
      "Call this instead of producing the object when the task cannot be fulfilled from the given context. Name exactly what is missing or impossible in `reason`, and list each concrete missing fact in `needs` so the caller can fetch it or ask the user.",
    inputSchema: jsonSchema<GenerationAbort>(
      GENERATION_ABORT_INPUT_SCHEMA as unknown as Parameters<typeof jsonSchema>[0],
    ),
  });
}

function refusalOf(
  toolCalls: ReadonlyArray<{ toolName: string; input: unknown }> | undefined,
): GenerationAbort | null {
  const call = toolCalls?.find((c) => c.toolName === ABORT_TOOL_NAME);
  if (!call) return null;
  return parseGenerationAbort(call.input);
}

function metadataReportsCache(meta: unknown): boolean {
  if (!meta || typeof meta !== "object") return false;
  const m = meta as Record<string, Record<string, unknown> | undefined>;
  return [m.anthropic?.usage, m.gateway?.usage].some(
    (usage) =>
      (usage as { cache_read_input_tokens?: unknown } | undefined)?.cache_read_input_tokens != null,
  );
}

function extractCacheRead(meta: unknown): number {
  if (!meta || typeof meta !== "object") return 0;
  const m = meta as Record<string, Record<string, unknown>>;
  const anthUsage = m.anthropic?.usage as { cache_read_input_tokens?: number } | undefined;
  if (anthUsage?.cache_read_input_tokens) return Number(anthUsage.cache_read_input_tokens);
  const gwUsage = m.gateway?.usage as { cache_read_input_tokens?: number } | undefined;
  return Number(gwUsage?.cache_read_input_tokens ?? 0);
}

function extractCacheCreation(meta: unknown): number {
  if (!meta || typeof meta !== "object") return 0;
  const m = meta as Record<string, Record<string, unknown>>;
  const anthUsage = m.anthropic?.usage as { cache_creation_input_tokens?: number } | undefined;
  const anthTop = m.anthropic?.cacheCreationInputTokens as number | undefined;
  if (anthUsage?.cache_creation_input_tokens) {
    return Number(anthUsage.cache_creation_input_tokens);
  }
  if (anthTop) return Number(anthTop);
  const gwUsage = m.gateway?.usage as { cache_creation_input_tokens?: number } | undefined;
  return Number(gwUsage?.cache_creation_input_tokens ?? 0);
}

export { NoSuchToolError, ProviderMisconfiguredError };
