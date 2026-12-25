import type { Executor } from "../../db/index.ts";
import {
  aiConnectionEndpoint,
  checkAndDecrement,
  DEFAULT_MODELS,
  fetchAiConnection,
  LlmAccessMissing,
  LlmBudgetExceededError,
  type LlmCallLogEntry,
  listAiConnections,
  readAiConnectionForRuntime,
  recordUsage,
  resolvePlaceholdersTypePreserving,
} from "../../llm/index.ts";
import {
  parsePlaceholders,
  WEB_SEARCH_STEP_OUTPUT_TOKENS,
  type WebSearchStep,
  webSearchPlaceholderRefusal,
  webSearchStepPlaceholders,
} from "../../workflows/index.ts";
import { combineSignals } from "../abort.ts";
import { SYSTEM_CLOCK } from "../clock.ts";
import { modelStepFrameText, modelStepTokenEstimate } from "../core/model-step.ts";
import {
  classifyWebSearchHttp,
  settleWebSearch,
  WEB_SEARCH_DEFAULT_MAX_RESULTS,
  WEB_SEARCH_DEFAULT_TIMEOUT_MS,
  type WebSearchProvider,
  type WebSearchProviderRequest,
  type WebSearchTransport,
  webSearchConnectionGap,
  webSearchProviderFor,
  webSearchQueryText,
  webSearchRequest,
  webSearchStepOutput,
  webSearchUsage,
} from "../core/web-search.ts";
import { resolveScopeForJsonata } from "../jsonata-bindings.ts";
import type { StepErrorDetail, StepResult, StepRunContext } from "../types.ts";

export interface WebSearchConnection {
  id: string;
  name: string;
  kind: string;
}

export type WebSearchSpendVerdict = { ok: true } | { ok: false; details: Record<string, unknown> };

export interface WebSearchDeps {
  findConnection(ref: string): Promise<WebSearchConnection | null>;
  send(
    connection: WebSearchConnection,
    request: WebSearchProviderRequest,
    signal: AbortSignal,
  ): Promise<{ status: number; body: unknown }>;
  tenantBudget(estimatedTokens: number): Promise<WebSearchSpendVerdict>;
  recordUsage(entry: LlmCallLogEntry): Promise<void>;
}

interface RunWebSearchStepParams {
  ctx: StepRunContext;
  step: WebSearchStep;
  scope: Record<string, unknown>;
}

const SPEND_LIMIT_MESSAGE =
  "This month's AI budget is reached, so this web search did not run. Raise the limit or continue this month under Settings › Usage, then run the workflow again.";

async function readBody(response: Response): Promise<unknown> {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export function defaultWebSearchDeps(db: Executor, tenantId: string): WebSearchDeps {
  return {
    async findConnection(ref) {
      const wanted = ref.trim().toLowerCase();
      const rows = await listAiConnections(db, tenantId);
      const row =
        rows.find((candidate) => candidate.id === ref.trim()) ??
        rows.find((candidate) => candidate.name.toLowerCase() === wanted);
      return row ? { id: row.id, name: row.name, kind: row.kind } : null;
    },
    async send(connection, request, signal) {
      const runtime = await readAiConnectionForRuntime(db, tenantId, connection.id);
      if (!runtime) throw new LlmAccessMissing(`AI connection "${connection.name}" was removed`);
      const endpoint = aiConnectionEndpoint(runtime);
      if (!endpoint)
        throw new LlmAccessMissing(`AI connection "${connection.name}" has no endpoint`);
      const headers = new Headers(endpoint.headers);
      headers.set("content-type", "application/json");
      const response = await fetchAiConnection(
        db,
        tenantId,
        new URL(`${endpoint.baseURL}${request.path}`),
        { method: request.method, headers, body: JSON.stringify(request.body), signal },
        fetch,
        runtime.transport,
      );
      return { status: response.status, body: await readBody(response) };
    },
    async tenantBudget(estimatedTokens) {
      const verdict = await checkAndDecrement(tenantId, estimatedTokens, db);
      return verdict.ok
        ? { ok: true }
        : {
            ok: false,
            details: {
              used: verdict.used,
              projected_tokens: verdict.projected_tokens,
              ...(verdict.spend ?? {}),
            },
          };
    },
    recordUsage: (entry) => recordUsage(entry, db),
  };
}

function failed(start: number, now: number, error: StepErrorDetail): StepResult {
  return { status: "failed", retry_count: 0, duration_ms: Math.max(0, now - start), error };
}

function parseErrorsOf(texts: ReadonlyArray<string | undefined>) {
  return texts.flatMap((text) =>
    text === undefined
      ? []
      : parsePlaceholders(text).errors.map((error) => ({
          token: text.slice(error.span.start, error.span.end),
        })),
  );
}

function modelFor(provider: WebSearchProvider, step: WebSearchStep): string {
  return step.model ?? DEFAULT_MODELS[provider].primary;
}

export async function runWebSearchStep(
  p: RunWebSearchStepParams,
  deps: WebSearchDeps = defaultWebSearchDeps(p.ctx.db, p.ctx.tenant_id),
): Promise<StepResult> {
  const clock = p.ctx.clock ?? SYSTEM_CLOCK;
  const start = clock.now();
  const placeholders = webSearchStepPlaceholders(p.step);
  const refusal = webSearchPlaceholderRefusal(placeholders);
  if (refusal) return failed(start, clock.now(), refusal);

  const scope = await resolveScopeForJsonata(p.ctx.db, p.ctx.tenant_id, p.scope, p.ctx.signal);
  const tokens = [...new Set(placeholders.map((placeholder) => placeholder.token))];
  const data = await resolvePlaceholdersTypePreserving(
    { tokens },
    {
      tenant_id: p.ctx.tenant_id,
      environment: p.ctx.execution_mode,
      db: p.ctx.db,
      input: scope.$input,
      scope,
      ...(p.ctx.principal ? { principal: p.ctx.principal } : {}),
    },
  );
  const unresolved = [...parseErrorsOf([p.step.query, p.step.instructions]), ...data.unresolved];
  if (unresolved.length > 0)
    return failed(start, clock.now(), {
      code: "placeholder_unresolved",
      message: `The web_search step references values that do not exist: ${unresolved
        .map((u) => u.token)
        .join(", ")}`,
      details: { unresolved },
    });
  const values = new Map(tokens.map((token, index) => [token, data.value.tokens[index]]));
  const frame = (template: string) =>
    modelStepFrameText(template, parsePlaceholders(template).tokens, values);

  const connection = await deps.findConnection(p.step.connection);
  const gap = webSearchConnectionGap(p.step.connection, connection);
  const provider = connection ? webSearchProviderFor(connection.kind) : null;
  if (gap || !connection || !provider)
    return failed(
      start,
      clock.now(),
      gap ?? { code: "web_search_capability_missing", message: "no capable connection" },
    );

  const maxResults = p.step.max_results ?? WEB_SEARCH_DEFAULT_MAX_RESULTS;
  const model = modelFor(provider, p.step);
  const query = webSearchQueryText(p.step.query, parsePlaceholders(p.step.query).tokens, values);
  const instructions = p.step.instructions ? frame(p.step.instructions) : "";
  const request = webSearchRequest(provider, {
    model,
    query,
    instructions,
    schema: p.step.output_schema,
    maxResults,
    allowedDomains: p.step.allowed_domains ?? [],
    maxOutputTokens: WEB_SEARCH_STEP_OUTPUT_TOKENS,
  });
  const estimate = modelStepTokenEstimate(
    [query, instructions, JSON.stringify(p.step.output_schema)],
    WEB_SEARCH_STEP_OUTPUT_TOKENS,
  );
  const usageBase = {
    tenant_id: p.ctx.tenant_id,
    flow: "workflow_step" as const,
    model,
    connection_id: connection.id,
    execution_id: p.ctx.execution_id,
  };

  try {
    p.ctx.llm_budget.checkPreCall(estimate);
  } catch (err) {
    if (!(err instanceof LlmBudgetExceededError)) throw err;
    return failed(start, clock.now(), {
      code: err.code,
      message: err.message,
      details: {
        running_total: err.running_total,
        estimated_call_tokens: err.estimated_call_tokens,
        cap: err.cap,
      },
    });
  }
  const spend = await deps.tenantBudget(estimate);
  if (!spend.ok) {
    await deps.recordUsage({
      ...usageBase,
      prompt_tokens: 0,
      completion_tokens: 0,
      latency_ms: 0,
      result: "quota_exhausted",
      error: "llm_spend_limit_reached",
    });
    return failed(start, clock.now(), {
      code: "llm_spend_limit_reached",
      message: SPEND_LIMIT_MESSAGE,
      details: spend.details,
    });
  }

  const timeoutMs = p.step.timeout_ms ?? WEB_SEARCH_DEFAULT_TIMEOUT_MS;
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort("timeout"), timeoutMs);
  const sentAt = clock.now();
  let answer: { status: number; body: unknown } | null = null;
  try {
    answer = await deps.send(connection, request, combineSignals([p.ctx.signal, timeout.signal]));
  } catch (err) {
    if (p.ctx.signal.aborted)
      return {
        status: "aborted",
        retry_count: 0,
        duration_ms: Math.max(0, clock.now() - start),
        error: { code: "aborted", message: "the run was stopped" },
      };
    if (err instanceof LlmAccessMissing)
      return failed(start, clock.now(), { code: err.code, message: err.message });
    if (!timeout.signal.aborted) throw err;
  } finally {
    clearTimeout(timer);
  }

  let transport: WebSearchTransport;
  if (answer === null) transport = { kind: "timeout" };
  else {
    const outcome = classifyWebSearchHttp(provider, answer.status, answer.body);
    if (outcome.kind === "failed") {
      await deps.recordUsage({
        ...usageBase,
        prompt_tokens: 0,
        completion_tokens: 0,
        latency_ms: Math.max(0, clock.now() - sentAt),
        result: outcome.status === 401 || outcome.status === 403 ? "key_rejected" : "error",
        error: outcome.code,
      });
      return failed(start, clock.now(), {
        code: outcome.code,
        message: outcome.message,
        details: { http_status: outcome.status, connection: connection.name },
      });
    }
    transport = outcome.transport;
  }

  const usage = answer ? webSearchUsage(answer.body) : { input_tokens: 0, output_tokens: 0 };
  const total = usage.input_tokens + usage.output_tokens;
  p.ctx.llm_budget.account({
    prompt_tokens: usage.input_tokens,
    completion_tokens: usage.output_tokens,
    total_tokens: total,
    cache_read_tokens: 0,
    cache_creation_tokens: 0,
  });
  await deps.recordUsage({
    ...usageBase,
    prompt_tokens: usage.input_tokens,
    completion_tokens: usage.output_tokens,
    latency_ms: Math.max(0, clock.now() - sentAt),
    result: transport.kind === "ok" ? "success" : "error",
    ...(transport.kind === "ok" ? {} : { error: `web_search_${transport.kind}` }),
  });

  const settled = settleWebSearch({ schema: p.step.output_schema, maxResults, transport });
  return {
    status: "succeeded",
    output: webSearchStepOutput(settled),
    retry_count: 0,
    duration_ms: Math.max(0, clock.now() - start),
    warnings: settled.warning
      ? [
          {
            code: "web_search_empty_result",
            identifier: settled.warning.code,
            message: settled.warning.message,
            details: { connection: connection.name, searches: settled.searches },
          },
        ]
      : [],
  };
}
