import type { McpInvokeResult } from "../../../connectors/drivers/mcp.ts";
import { logger } from "../../../logging/index.ts";
import { MCP_WIRE_METHOD } from "../../../mcp/client/remote-call.ts";
import { recordRequestRetry } from "../../../observability/instrumentation.ts";
import type { RequestStep } from "../../../workflows/types.ts";
import { type Clock, SYSTEM_CLOCK } from "../../clock.ts";
import { WRITE_OUTCOME_GUIDANCE } from "../../core/status.ts";
import type { ConnectorResolutionSummary, RunWrites, StepResult } from "../../types.ts";
import { RequestError } from "./errors.ts";
import { backoffMs, requestMaxAttempts, resolveRetryPolicy } from "./retry.ts";
import { notRepeatedMessage, retrySkip, retrySkipFacts } from "./write-retry.ts";

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(new RequestError("aborted", "abort"));
      return;
    }
    const t = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(t);
      reject(new RequestError("aborted", "abort"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export const MCP_TIMEOUT_DURING_WRITE = "mcp_timeout_during_write";

function isMcpAvailabilityFailure(failure: McpInvokeResult["failure"]): boolean {
  return failure === "transport" || failure === "timeout" || failure === "not_connected";
}

function mcpRateLimited(result: McpInvokeResult): boolean {
  return !result.ok && result.http_status === 429;
}

function writeOutcomeUnclear(result: McpInvokeResult): boolean {
  return (
    (result.failure === "timeout" || result.failure === "transport") && result.effect !== "read"
  );
}

interface RunMcpWithRetryParams {
  attempt: () => Promise<McpInvokeResult>;
  step: Pick<RequestStep, "max_retries" | "retry_backoff_ms" | "error_policy">;
  run_writes?: RunWrites;
  signal: AbortSignal;
  start: number;
  clock?: Clock;
  connector: ConnectorResolutionSummary;
  operation: string;
  connector_id: string;
}

export function mcpRemoteErrorResult(p: {
  step: Pick<RequestStep, "error_policy">;
  operation: string;
  content: unknown;
  output: unknown;
  retry_count: number;
  duration_ms: number;
  request_meta?: StepResult["request_meta"];
}): StepResult {
  const detail = remoteErrorText(p.content);
  const requestMeta = p.request_meta === undefined ? {} : { request_meta: p.request_meta };
  if ((p.step.error_policy ?? "none") === "all") {
    return {
      status: "succeeded",
      output: p.output,
      retry_count: p.retry_count,
      duration_ms: p.duration_ms,
      ...requestMeta,
      warnings: [
        {
          code: "mcp_remote_error",
          message: `mcp ${p.operation} reported an error: ${detail}`,
        },
      ],
    };
  }
  return {
    status: "failed",
    output: p.output,
    retry_count: p.retry_count,
    duration_ms: p.duration_ms,
    ...requestMeta,
    error: {
      code: "mcp_remote_error",
      message: `mcp ${p.operation} failed: ${detail}`,
    },
  };
}

export async function runMcpWithRetry(p: RunMcpWithRetryParams): Promise<StepResult> {
  const clock = p.clock ?? SYSTEM_CLOCK;
  const policy = resolveRetryPolicy(p.step as RequestStep);
  const max_attempts = requestMaxAttempts(p.step);
  let finalAttempt = 0;
  let last: McpInvokeResult | null = null;

  for (let attempt = 0; attempt < max_attempts; attempt++) {
    finalAttempt = attempt;
    last = await p.attempt();
    const rateLimited = mcpRateLimited(last);
    if (rateLimited && retrySkip(last.effect !== "read", p.run_writes)) break;
    if (
      !rateLimited &&
      (last.ok || !isMcpAvailabilityFailure(last.failure) || writeOutcomeUnclear(last))
    )
      break;
    if (attempt >= max_attempts - 1) break;
    const reason = rateLimited ? "mcp_http_429" : `mcp_${last.failure}`;
    const wait = backoffMs(attempt, policy.backoff_base_ms);
    logger.info({
      module: "execution",
      action: "request.retry",
      msg: `retrying mcp ${p.operation} in ${Math.round(wait)}ms`,
      reason,
      attempt_no: attempt,
      total_attempts: max_attempts,
      delay_ms: Math.round(wait),
      next_attempt_at: new Date(clock.now() + wait).toISOString(),
      connector_id: p.connector_id,
    });
    recordRequestRetry({ connector_id: p.connector_id, reason });
    await sleep(wait, p.signal);
  }

  if (!last) {
    return {
      status: "failed",
      retry_count: 0,
      duration_ms: clock.now() - p.start,
      error: { code: "mcp_error", message: "no attempt was made" },
    };
  }

  const request_meta = {
    driver: "mcp" as const,
    operation: p.operation,
    bytes_in: last.bytes,
    connector: p.connector,
    ...(last.tool_name !== undefined ? { tool_name: last.tool_name } : {}),
    ...(last.task ? { extras: { external_mcp_task: last.task } } : {}),
  };

  const output =
    last.wire_method === MCP_WIRE_METHOD.call_tool
      ? { content: last.content, structured_content: last.structured_content ?? null }
      : last.content;

  if (last.ok) {
    return {
      status: "succeeded",
      output,
      retry_count: finalAttempt,
      duration_ms: clock.now() - p.start,
      request_meta,
    };
  }

  const detail = remoteErrorText(last.content);

  if (mcpRateLimited(last)) {
    const skip = retrySkip(last.effect !== "read", p.run_writes);
    const tool = last.tool_name ?? p.operation;
    return {
      status: "failed",
      output,
      retry_count: finalAttempt,
      duration_ms: clock.now() - p.start,
      request_meta,
      error: {
        code: "upstream_rate_limited",
        message: skip
          ? notRepeatedMessage(skip, 429, `the tool “${tool}”`)
          : `The tool “${tool}” answered http 429 on every attempt. Run the workflow again after the provider's reset time.`,
        upstream_status: 429,
        ...(skip ? { details: retrySkipFacts(skip) } : {}),
      },
    };
  }

  if (last.failure === "remote_error") {
    const result = mcpRemoteErrorResult({
      step: p.step,
      operation: p.operation,
      content: last.content,
      output,
      retry_count: finalAttempt,
      duration_ms: clock.now() - p.start,
      request_meta,
    });
    if (result.status !== "succeeded") return result;
    logger.warn({
      module: "execution",
      action: "mcp.remote_error_accepted",
      connector_id: p.connector_id,
      operation: p.operation,
    });
    return result;
  }

  if (writeOutcomeUnclear(last)) {
    const tool = last.tool_name ?? p.operation;
    return {
      status: "failed",
      output,
      retry_count: finalAttempt,
      duration_ms: clock.now() - p.start,
      request_meta,
      error: {
        code: last.failure === "timeout" ? MCP_TIMEOUT_DURING_WRITE : "mcp_transport_during_write",
        message:
          last.failure === "timeout"
            ? `The tool “${tool}” did not answer in time while it was sending a change. It may have reached the target.`
            : `The connection to “${tool}” failed while sending a change. It may have reached the target.`,
        guidance: WRITE_OUTCOME_GUIDANCE,
      },
    };
  }

  if (last.failure === "cancelled") {
    return {
      status: "aborted",
      retry_count: finalAttempt,
      duration_ms: clock.now() - p.start,
      request_meta,
      error: {
        code: "mcp_cancelled",
        message: `mcp ${p.operation} was cancelled: the run was aborted`,
      },
    };
  }

  return {
    status: "failed",
    output,
    retry_count: finalAttempt,
    duration_ms: clock.now() - p.start,
    request_meta,
    error: {
      code: isMcpAvailabilityFailure(last.failure) ? "mcp_unavailable" : "mcp_remote_error",
      message: `mcp ${p.operation} failed: ${detail}`,
    },
  };
}

function remoteErrorText(content: unknown): string {
  if (content === null || content === undefined) return "no detail";
  if (typeof content === "string") return content.slice(0, 500);
  if (Array.isArray(content)) {
    const texts = content
      .map((c) =>
        c && typeof c === "object" && typeof (c as { text?: unknown }).text === "string"
          ? (c as { text: string }).text
          : null,
      )
      .filter((t): t is string => t !== null);
    if (texts.length > 0) return texts.join("; ").slice(0, 500);
  }
  if (typeof content === "object") {
    const err = (content as { error?: unknown }).error;
    if (typeof err === "string") return err.slice(0, 500);
  }
  try {
    return (JSON.stringify(content) ?? "no detail").slice(0, 500);
  } catch {
    return "no detail";
  }
}
