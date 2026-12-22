import { type GraphqlOperation, inferGraphqlOperation } from "@shared/side-effects.ts";
import type { RunWrites, StepResult } from "../../types.ts";
import { RequestError } from "./errors.ts";
import { isIdempotent } from "./retry.ts";

export type RetrySkip = "write_not_repeated" | "run_already_wrote";

export interface RetrySkipFacts {
  retried: false;
  retry_skipped: RetrySkip;
}

export function graphqlOperationOf(query: string | null | undefined): GraphqlOperation {
  return inferGraphqlOperation(query) ?? "mutation";
}

export function requestIsWrite(method: string, retrySafe: boolean): boolean {
  return !retrySafe && !isIdempotent(method);
}

export function retrySkip(write: boolean, runWrites: RunWrites | undefined): RetrySkip | null {
  if (write) return "write_not_repeated";
  return runWrites?.wrote === true ? "run_already_wrote" : null;
}

export function retrySkipFacts(skip: RetrySkip): RetrySkipFacts {
  return { retried: false, retry_skipped: skip };
}

export function notRepeatedMessage(skip: RetrySkip, status: number, subject = "upstream"): string {
  return skip === "write_not_repeated"
    ? `${subject} answered http ${status} to a write; the request was sent once and not repeated, so the provider never receives it twice. Check the target before you run it again.`
    : `${subject} answered http ${status}; the request was not repeated because an earlier step in this run already wrote.`;
}

export function notRepeatedError(p: {
  skip: RetrySkip;
  status: number;
  rate_limited: boolean;
  health_hint?: Record<string, unknown> | undefined;
  retry_after?: string | null | undefined;
}): RequestError {
  return new RequestError(
    notRepeatedMessage(p.skip, p.status),
    p.rate_limited ? "upstream_rate_limited" : "http_5xx",
    p.status,
    {
      ...(p.health_hint ? { health_hint: p.health_hint } : {}),
      ...(p.retry_after ? { retry_after: p.retry_after } : {}),
      retry: retrySkipFacts(p.skip),
    },
  );
}

export function writeConnectionError(err: { message?: string; code?: unknown }): RequestError {
  const cause = err.message?.replace(/[.\s]+$/, "");
  const message =
    err.code === "egress_blocked"
      ? (err.message ?? "egress blocked")
      : `The connection failed while sending a change${cause ? ` (${cause})` : ""}. It may have reached the target, so the request was not repeated. Check the target before you run it again.`;
  return new RequestError(message, "connection", undefined, {
    retry: retrySkipFacts("write_not_repeated"),
  });
}

export function pickRetrySkipFacts(err: unknown): RetrySkipFacts | null {
  const retry = (err as { meta?: { retry?: unknown } } | null)?.meta?.retry as
    | { retried?: unknown; retry_skipped?: unknown }
    | undefined;
  if (retry?.retried !== false) return null;
  return retry.retry_skipped === "write_not_repeated" || retry.retry_skipped === "run_already_wrote"
    ? { retried: false, retry_skipped: retry.retry_skipped }
    : null;
}

const CLEAR_REFUSALS = new Set([
  "upstream_rate_limited",
  "http_429",
  "http_4xx",
  "authority_invalid",
  "request_invalid",
  "egress_blocked",
  "robots_disallowed",
  "connector_driver_mismatch",
]);

export function stepLeavesRunWritten(
  effects: readonly ("read" | "write")[],
  result: Pick<StepResult, "status" | "held" | "error">,
): boolean {
  if (!effects.includes("write") || result.held === true) return false;
  if (result.status === "succeeded") return true;
  const upstream = result.error?.upstream_status;
  if (upstream !== undefined && upstream >= 400 && upstream < 500) return false;
  return !CLEAR_REFUSALS.has(result.error?.code ?? "");
}
