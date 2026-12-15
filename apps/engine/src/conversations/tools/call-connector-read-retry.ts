import { retryAfterHeaderMs } from "@shared/backoff.ts";
import { graphqlApprovalOperation } from "../../identity/index.ts";

export const READ_RETRY_STATUSES: ReadonlySet<number> = new Set([429, 503]);
export const READ_RETRY_DEFAULT_WAIT_MS = 350;
export const READ_RETRY_MAX_WAIT_MS = 2000;

export type ReadRetryDriver = "http" | "graphql" | "postgres" | "s3";

export function isRetryableRead(
  driver: ReadRetryDriver,
  args: { method?: string | undefined; body?: unknown },
): boolean {
  if (driver === "graphql") return graphqlApprovalOperation(args.body) === "query";
  if (driver === "http" || driver === "s3") {
    const method = (args.method ?? "GET").toUpperCase();
    return method === "GET" || method === "HEAD";
  }
  return false;
}

function header(headers: Record<string, string>, name: string): string | undefined {
  const wanted = name.toLowerCase();
  for (const [key, value] of Object.entries(headers))
    if (key.toLowerCase() === wanted) return value;
  return undefined;
}

export function readRetryDelayMs(
  status: number,
  headers: Record<string, string>,
  nowMs: number,
): number | null {
  if (!READ_RETRY_STATUSES.has(status)) return null;
  const asked = retryAfterHeaderMs(header(headers, "retry-after"), nowMs);
  if (asked === null) return READ_RETRY_DEFAULT_WAIT_MS;
  return asked > READ_RETRY_MAX_WAIT_MS ? null : asked;
}

export function waitForRetry(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const done = (value: boolean) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      resolve(value);
    };
    const onAbort = () => done(false);
    const timer = setTimeout(() => done(true), Math.max(0, ms));
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export interface ReadRetryAttempt {
  status: number;
  waited_ms: number;
  latency_ms: number;
}

export interface ReadRetryOptions {
  retryable: boolean;
  signal?: AbortSignal | undefined;
  now?: () => number;
  wait?: (ms: number, signal?: AbortSignal) => Promise<boolean>;
  onRetry?: (attempt: ReadRetryAttempt) => Promise<void> | void;
}

export async function withReadRetry<T extends { status: number; headers: Record<string, string> }>(
  send: () => Promise<T>,
  options: ReadRetryOptions,
): Promise<{ result: T; retried: ReadRetryAttempt | null }> {
  const now = options.now ?? Date.now;
  const started = now();
  const first = await send();
  if (!options.retryable) return { result: first, retried: null };
  const delay = readRetryDelayMs(first.status, first.headers, now());
  if (delay === null) return { result: first, retried: null };
  const attempt: ReadRetryAttempt = {
    status: first.status,
    waited_ms: delay,
    latency_ms: now() - started,
  };
  const waited = await (options.wait ?? waitForRetry)(delay, options.signal);
  if (!waited || options.signal?.aborted) return { result: first, retried: null };
  await options.onRetry?.(attempt);
  return { result: await send(), retried: attempt };
}
