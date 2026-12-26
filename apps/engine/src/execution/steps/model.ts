import {
  invoke,
  LlmBudgetExceededError,
  LlmError,
  LlmGenerationAborted,
  LlmOutputTruncated,
  LlmOutputUnreadable,
  LlmProviderError,
  LlmSpendLimitReached,
  resolvePlaceholdersTypePreserving,
} from "../../llm/index.ts";
import {
  MODEL_STEP_DEFAULT_OUTPUT_TOKENS,
  MODEL_STEP_MAX_OUTPUT_TOKENS,
  type ModelStep,
  modelStepPlaceholderRefusal,
  modelStepPlaceholders,
  parsePlaceholders,
} from "../../workflows/index.ts";
import { combineSignals } from "../abort.ts";
import { SYSTEM_CLOCK } from "../clock.ts";
import {
  MODEL_DECLINED,
  MODEL_OUTPUT_INVALID,
  MODEL_OUTPUT_TRUNCATED,
  MODEL_PROVIDER_ERROR,
  type ModelStepFailure,
  modelStepCorrection,
  modelStepFirstAttempt,
  modelStepFrameText,
  modelStepOutcome,
  modelStepTokenEstimate,
  modelStepUserText,
} from "../core/model-step.ts";
import { resolveScopeForJsonata } from "../jsonata-bindings.ts";
import type { StepResult, StepRunContext } from "../types.ts";

type ModelTurn = { role: "user" | "assistant"; content: string };

interface RunModelStepParams {
  ctx: StepRunContext;
  step: ModelStep;
  scope: Record<string, unknown>;
}

const SPEND_LIMIT_MESSAGE =
  "This month's AI budget is reached, so this model step did not run. Raise the limit or continue this month under Settings › Usage, then run the workflow again.";

function failed(start: number, now: number, failure: ModelStepFailure, retryCount = 0): StepResult {
  return {
    status: "failed",
    retry_count: retryCount,
    duration_ms: Math.max(0, now - start),
    error: {
      code: failure.code,
      message: failure.message,
      ...(failure.details ? { details: failure.details } : {}),
    },
  };
}

function parseErrorsOf(texts: ReadonlyArray<string | undefined>) {
  return texts.flatMap((text) =>
    text === undefined
      ? []
      : parsePlaceholders(text).errors.map((error) => ({
          token: text.slice(error.span.start, error.span.end),
          code: "parse_error" as const,
          message: `${error.code}: ${error.message}`,
        })),
  );
}

function truncatedMessage(limit: number): string {
  return limit < MODEL_STEP_MAX_OUTPUT_TOKENS
    ? `The model's answer reached max_output_tokens (${limit}) before its JSON was complete. Raise max_output_tokens on this step (up to ${MODEL_STEP_MAX_OUTPUT_TOKENS}) or ask for a shorter answer, then run again.`
    : `The model's answer reached max_output_tokens (${limit}) before its JSON was complete. Ask for a shorter answer, for example fewer or shorter items, then run again.`;
}

function invokeFailure(err: unknown, maxOutputTokens: number): ModelStepFailure | null {
  if (err instanceof LlmOutputTruncated) {
    return {
      code: MODEL_OUTPUT_TRUNCATED,
      message: truncatedMessage(maxOutputTokens),
      details: {
        finish_reason: "length",
        output_tokens: err.output_tokens,
        max_output_tokens: maxOutputTokens,
      },
    };
  }
  if (err instanceof LlmOutputUnreadable) {
    return {
      code: MODEL_OUTPUT_INVALID,
      message: "The model's answer could not be read as JSON for the step's output_schema.",
      details: {
        ...(err.finish_reason ? { finish_reason: err.finish_reason } : {}),
        max_output_tokens: maxOutputTokens,
      },
    };
  }
  if (err instanceof LlmGenerationAborted) {
    return {
      code: MODEL_DECLINED,
      message: err.message,
      ...(err.details ? { details: err.details } : {}),
    };
  }
  if (err instanceof LlmProviderError) {
    return {
      code: MODEL_PROVIDER_ERROR,
      message: err.message,
      details: {
        ...(err.details ?? {}),
        provider_error_kind: err.kind,
        max_output_tokens: maxOutputTokens,
      },
    };
  }
  if (err instanceof LlmSpendLimitReached) {
    return {
      code: err.code,
      message: SPEND_LIMIT_MESSAGE,
      ...(err.details ? { details: err.details } : {}),
    };
  }
  if (err instanceof LlmBudgetExceededError) {
    return {
      code: err.code,
      message: err.message,
      details: {
        running_total: err.running_total,
        estimated_call_tokens: err.estimated_call_tokens,
        cap: err.cap,
      },
    };
  }
  if (err instanceof LlmError) {
    return {
      code: err.code,
      message: err.message,
      ...(err.details ? { details: err.details } : {}),
    };
  }
  return null;
}

export async function runModelStep(p: RunModelStepParams): Promise<StepResult> {
  const clock = p.ctx.clock ?? SYSTEM_CLOCK;
  const start = clock.now();
  const placeholders = modelStepPlaceholders(p.step);
  const refusal = modelStepPlaceholderRefusal(placeholders);
  if (refusal) return failed(start, clock.now(), refusal);

  const scope = await resolveScopeForJsonata(p.ctx.db, p.ctx.tenant_id, p.scope, p.ctx.signal);
  const resolverCtx = {
    tenant_id: p.ctx.tenant_id,
    environment: p.ctx.execution_mode,
    db: p.ctx.db,
    input: scope.$input,
    scope,
    ...(p.ctx.principal ? { principal: p.ctx.principal } : {}),
  };
  const tokens = [
    ...new Set(
      placeholders
        .filter((placeholder) => placeholder.field === "prompt" || placeholder.field === "system")
        .map((placeholder) => placeholder.token),
    ),
  ];
  const data = await resolvePlaceholdersTypePreserving(
    { tokens, input: p.step.input },
    resolverCtx,
  );
  const unresolved = [...parseErrorsOf([p.step.prompt, p.step.system]), ...data.unresolved];
  if (unresolved.length > 0) {
    return failed(start, clock.now(), {
      code: "placeholder_unresolved",
      message: `The model step references values that do not exist: ${unresolved
        .map((u) => u.token)
        .join(", ")}`,
      details: { unresolved },
    });
  }
  const values = new Map(tokens.map((token, index) => [token, data.value.tokens[index]]));
  const frame = (template: string) =>
    modelStepFrameText(template, parsePlaceholders(template).tokens, values);
  const system = p.step.system ? frame(p.step.system) : undefined;
  const userText = modelStepUserText(frame(p.step.prompt), data.value.input);
  const maxOutputTokens = p.step.max_output_tokens ?? MODEL_STEP_DEFAULT_OUTPUT_TOKENS;
  const timeout = new AbortController();
  const timer =
    p.step.timeout_ms !== undefined
      ? setTimeout(() => timeout.abort("timeout"), p.step.timeout_ms)
      : undefined;
  const call = async (turns: ModelTurn[]) => {
    p.ctx.llm_budget.checkPreCall(
      modelStepTokenEstimate([system, ...turns.map((turn) => turn.content)], maxOutputTokens),
    );
    const answer = await invoke(
      {
        flow: "workflow_step",
        tenant_id: p.ctx.tenant_id,
        user_turns: turns,
        ...(system ? { system } : {}),
        max_output_tokens: maxOutputTokens,
        output_json_schema: p.step.output_schema,
        principal: p.ctx.principal ?? null,
        telemetry_metadata: {
          execution_id: p.ctx.execution_id,
          workflow_id: p.ctx.workflow_id,
          step_id: p.step.id,
        },
        signal: combineSignals([p.ctx.signal, timeout.signal]),
      },
      p.ctx.db,
    );
    p.ctx.llm_budget.account({
      prompt_tokens: answer.usage.input_tokens,
      completion_tokens: answer.usage.output_tokens,
      total_tokens: answer.usage.input_tokens + answer.usage.output_tokens,
      cache_read_tokens: answer.usage.cache_read_tokens,
      cache_creation_tokens: answer.usage.cache_creation_tokens,
    });
    return answer;
  };
  let retryCount = 0;
  try {
    const turns: ModelTurn[] = [{ role: "user", content: userText }];
    const first = await call(turns);
    const firstOutcome = modelStepOutcome(first, p.step.output_schema);
    if (firstOutcome.ok) {
      return {
        status: "succeeded",
        output: firstOutcome.output,
        retry_count: 0,
        duration_ms: Math.max(0, clock.now() - start),
      };
    }
    const correction = modelStepCorrection(first, p.step.output_schema);
    if (correction === null) return failed(start, clock.now(), firstOutcome.failure);
    const firstAttempt = modelStepFirstAttempt(firstOutcome.failure);
    retryCount = 1;
    const second = await call([
      ...turns,
      { role: "assistant", content: first.text || JSON.stringify(first.object) },
      { role: "user", content: correction },
    ]);
    const outcome = modelStepOutcome(second, p.step.output_schema);
    if (!outcome.ok) {
      return failed(
        start,
        clock.now(),
        {
          ...outcome.failure,
          details: { ...outcome.failure.details, attempts: 2, first_attempt: firstAttempt },
        },
        retryCount,
      );
    }
    return {
      status: "succeeded",
      output: outcome.output,
      retry_count: retryCount,
      duration_ms: Math.max(0, clock.now() - start),
      warnings: [
        {
          code: "model_output_corrected",
          identifier: p.step.id,
          message:
            "The model's first answer did not match the step's output_schema. The step asked once more with the validation error and the second answer matched. State the schema's limits in the prompt to avoid the extra call.",
          details: { attempts: 2, first_attempt: firstAttempt },
        },
      ],
    };
  } catch (err) {
    if (timeout.signal.aborted) {
      return {
        status: "timed_out",
        retry_count: retryCount,
        duration_ms: Math.max(0, clock.now() - start),
        error: {
          code: "model_step_timeout",
          message: `model step exceeded ${p.step.timeout_ms}ms`,
        },
      };
    }
    if (p.ctx.signal.aborted) {
      return {
        status: "aborted",
        retry_count: retryCount,
        duration_ms: Math.max(0, clock.now() - start),
        error: { code: "aborted", message: "the run was stopped" },
      };
    }
    const failure = invokeFailure(err, maxOutputTokens);
    if (!failure) throw err;
    return failed(start, clock.now(), failure, retryCount);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
