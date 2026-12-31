import { retryAfterJitterMs } from "@shared/backoff.ts";
import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { taskRuns } from "../db/schema/index.ts";
import type { NotificationEvent } from "./matcher.ts";

const MINUTE_MS = 60_000;
const REDELIVERY_GAPS_MS = [1, 5, 15, 60, 180].map((minutes) => minutes * MINUTE_MS);
const TASK_RUN_STATES: Readonly<Record<string, string>> = {
  "task_run.waiting": "waiting",
  "task_run.result_ready": "result_ready",
};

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

export async function stillConcerns(db: Db, event: NotificationEvent): Promise<boolean> {
  const state = TASK_RUN_STATES[event.type];
  const task_run_id = event.payload?.task_run_id;
  if (!state || typeof task_run_id !== "string") return true;
  const [run] = await db
    .select({ state: taskRuns.state, waiting_reason: taskRuns.waiting_reason })
    .from(taskRuns)
    .where(and(eq(taskRuns.tenant_id, event.tenant_id), eq(taskRuns.id, task_run_id)))
    .limit(1);
  if (run?.state !== state) return false;
  return state !== "waiting" || run.waiting_reason === event.payload?.waiting_reason;
}
