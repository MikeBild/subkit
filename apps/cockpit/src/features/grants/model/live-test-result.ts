export function liveTestState(
  value: unknown,
): "blocked" | "pending" | "running" | "succeeded" | "failed" | null {
  if (!value || typeof value !== "object" || !("live_test" in value)) return null;
  const result = value.live_test;
  if (!result || typeof result !== "object" || !("state" in result)) return null;
  const state = result.state;
  if (state === "queued") return "pending";
  return state === "blocked" || state === "running" || state === "succeeded" || state === "failed"
    ? state
    : null;
}

const BLOCKED_REASONS = [
  "queue_unavailable",
  "conversation_forbidden",
  "execution_suppressed",
  "version_not_current",
  "run_rejected",
  "enqueue_failed",
  "run_failed",
] as const;

export type LiveTestBlockedReason = (typeof BLOCKED_REASONS)[number];

function isBlockedReason(value: unknown): value is LiveTestBlockedReason {
  return BLOCKED_REASONS.some((reason) => reason === value);
}

export function liveTestBlockedReason(value: unknown): LiveTestBlockedReason | null {
  if (!value || typeof value !== "object" || !("live_test" in value)) return null;
  const result = value.live_test;
  if (!result || typeof result !== "object" || !("reason" in result)) return null;
  return isBlockedReason(result.reason) ? result.reason : null;
}
