import { retryAfterJitterMs } from "@shared/backoff.ts";

const MINUTE_MS = 60_000;
const REDELIVERY_GAPS_MS = [1, 5, 15, 60, 180].map((minutes) => minutes * MINUTE_MS);

export interface NotificationRedelivery {
  rule_id: string;
  attempt: number;
  delay_ms: number;
}

export type EnqueueRedelivery = (redelivery: NotificationRedelivery) => Promise<void>;

export function nextRedelivery(
  rule_id: string,
  attempt: number,
  earliest_ms: number,
  random: number = Math.random(),
): NotificationRedelivery | null {
  const gap = REDELIVERY_GAPS_MS[attempt];
  if (gap === undefined) return null;
  const spread = gap * Math.min(Math.max(random, 0), 1);
  return {
    rule_id,
    attempt: attempt + 1,
    delay_ms: Math.ceil(retryAfterJitterMs(Math.max(0, earliest_ms), random) + spread),
  };
}

export function refusedByRateLimit(error: unknown): number | null {
  const refused = error as { code?: unknown; retryAfter?: unknown } | null;
  if (refused?.code !== "RATE_LIMITED") return null;
  return typeof refused.retryAfter === "number" && Number.isFinite(refused.retryAfter)
    ? refused.retryAfter * 1000
    : MINUTE_MS;
}
