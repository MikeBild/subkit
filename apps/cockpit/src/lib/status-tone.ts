import {
  fromConnector,
  fromExecution,
  STATUS_TONE,
  type StatusState,
  type StatusTone,
} from "@ui/lib/status-vocabulary";

export type BadgeTone = StatusTone;

const TONES: Partial<Record<string, BadgeTone>> = {
  ok: "ok",
  success: "ok",
  completed: "ok",
  succeeded: "ok",
  enabled: "ok",
  active: "ok",
  approved: "ok",
  applied: "ok",
  ready: "ok",
  clean: "ok",
  committed: "ok",
  valid: "ok",
  verified: "ok",
  failing: "error",
  stopped: "error",
  repair_required: "warn",
  waiting_approval: "warn",
  waiting_connector: "warn",
  failed: "error",
  error: "error",
  expired: "error",
  needs_reauth: "error",
  rejected: "error",
  denied: "error",
  timed_out: "error",
  timeout: "error",
  aborted: "error",
  infected: "error",
  critical: "error",
  unreadable: "error",
  pending: "warn",
  running: "warn",
  queued: "warn",
  waiting_budget: "warn",
  uncertain: "warn",
  processing: "warn",
  uploading: "warn",
  scanning: "warn",
  degraded: "warn",
  needs_attention: "warn",
  needs_update: "warn",
  expiring: "warn",
  awaiting_input: "warn",
  proposed: "warn",
  warn: "warn",
};

const VOCABULARY_EXTRA: Partial<Record<string, StatusState>> = {
  result_ready: "you",
  sleeping: "service",
  abandoned: "stopped",
  stale: "stopped",
};

/**
 * Run, task-run and Connector statuses take their tone from the shared status vocabulary;
 * every other status (people, drafts, files, reviews) keeps its own tone.
 */
export function statusTone(state: string): BadgeTone {
  const value = state.toLowerCase();
  const vocabulary = fromExecution(value) ?? fromConnector(value) ?? VOCABULARY_EXTRA[value];
  if (vocabulary) return STATUS_TONE[vocabulary];
  return TONES[value] ?? "neutral";
}
