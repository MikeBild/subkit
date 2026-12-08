import type { LucideIcon } from "lucide-react";
import { Check, Circle, Hand, Hourglass, Loader2, Square, X } from "lucide-react";
import { STATUS_WORDS, TURN_PHASE_WORDS } from "../i18n/status-words";

export { STATUS_WORDS, TURN_PHASE_WORDS };

export const STATUS_STATES = [
  "preparing",
  "running",
  "you",
  "service",
  "done",
  "failed",
  "stopped",
] as const;

export type StatusState = (typeof STATUS_STATES)[number];

export type StatusTone = "info" | "accent" | "warn" | "ok" | "error" | "neutral";

export const STATUS_PILL_TONE = {
  info: "info",
  accent: "info",
  warn: "warning",
  ok: "success",
  error: "danger",
  neutral: "neutral",
} as const satisfies Record<StatusTone, "info" | "warning" | "success" | "danger" | "neutral">;

export const STATUS_TONE: Record<StatusState, StatusTone> = {
  preparing: "info",
  running: "info",
  you: "accent",
  service: "warn",
  done: "ok",
  failed: "error",
  stopped: "neutral",
};

export const STATUS_MOTION: Record<StatusState, "pulse" | "spin" | "none"> = {
  preparing: "pulse",
  running: "spin",
  you: "none",
  service: "none",
  done: "none",
  failed: "none",
  stopped: "none",
};

export const STATUS_ICON: Record<StatusState, LucideIcon> = {
  preparing: Circle,
  running: Loader2,
  you: Hand,
  service: Hourglass,
  done: Check,
  failed: X,
  stopped: Square,
};

export const TURN_PHASES = ["context", "thinking", "step", "writing", "you"] as const;
export type TurnPhase = (typeof TURN_PHASES)[number];

export type StepState = "done" | "active" | "pending" | "waiting" | "failed";

export function isOpenState(state: StatusState): boolean {
  return state === "preparing" || state === "running" || state === "you" || state === "service";
}

export function isBusyState(state: StatusState): boolean {
  return state === "preparing" || state === "running" || state === "service";
}

const EXECUTION: Readonly<Record<string, StatusState>> = {
  queued: "preparing",
  pending: "preparing",
  running: "running",
  waiting_approval: "you",
  awaiting_input: "you",
  waiting_for_device: "service",
  waiting_for_mcp_task: "service",
  waiting_budget: "service",
  waiting_connector: "service",
  uncertain: "service",
  succeeded: "done",
  completed: "done",
  failed: "failed",
  timed_out: "failed",
  timeout: "failed",
  aborted: "stopped",
  cancelled: "stopped",
  canceled: "stopped",
};

export function fromExecution(status: string | null | undefined): StatusState | null {
  if (!status) return null;
  return EXECUTION[status.toLowerCase()] ?? null;
}

export type WaitingPartyLike = "you" | "budget" | "ai_access" | string;

export function fromTaskRun(
  state: string | null | undefined,
  party?: WaitingPartyLike | null,
): StatusState | null {
  switch (state) {
    case "running":
      return "running";
    case "waiting":
      return party === "budget" || party === "ai_access" ? "service" : "you";
    case "sleeping":
      return "service";
    case "result_ready":
      return "you";
    case "completed":
      return "done";
    case "failed":
      return "failed";
    case "aborted":
      return "stopped";
    default:
      return null;
  }
}

const CONVERSATION: Readonly<Record<string, StatusState>> = {
  in_progress: "running",
  awaiting_input: "you",
  awaiting_you: "you",
  answered: "done",
  committed: "done",
  abandoned: "stopped",
  stale: "stopped",
  failed: "failed",
};

export function fromConversation(status: string | null | undefined): StatusState | null {
  if (!status) return null;
  return CONVERSATION[status.toLowerCase()] ?? null;
}

const INTEGRATION: Readonly<Record<string, StatusState>> = {
  ok: "done",
  healthy: "done",
  degraded: "service",
  needs_attention: "service",
  needs_reauth: "you",
  needs_update: "failed",
  failing: "failed",
  blocked: "failed",
};

export function fromConnector(health: string | null | undefined): StatusState | null {
  if (!health) return null;
  return INTEGRATION[health.toLowerCase()] ?? null;
}

const PLAYBOOK: Readonly<Record<string, StatusState>> = {
  open: "preparing",
  prepared: "you",
  in_progress: "running",
  waiting: "you",
  blocked: "failed",
  completed: "done",
  cancelled: "stopped",
};

export function fromPlaybook(status: string | null | undefined): StatusState | null {
  if (!status) return null;
  return PLAYBOOK[status] ?? null;
}

export type TurnSignal =
  | "pending"
  | "preparing"
  | "composing"
  | "tool"
  | "writing"
  | "retry"
  | "question"
  | "approval"
  | "error"
  | "stopped"
  | "done";

export function fromTurn(signal: TurnSignal): StatusState {
  switch (signal) {
    case "pending":
    case "preparing":
      return "preparing";
    case "composing":
    case "tool":
    case "writing":
      return "running";
    case "retry":
      return "service";
    case "question":
    case "approval":
      return "you";
    case "error":
      return "failed";
    case "stopped":
      return "stopped";
    case "done":
      return "done";
  }
}

const STALE: Readonly<Record<string, StatusState>> = { stale: "stopped", abandoned: "stopped" };

export function fromAnyStatus(status: string | null | undefined): StatusState | null {
  if (!status) return null;
  const value = status.toLowerCase();
  return (
    EXECUTION[value] ??
    fromTaskRun(value) ??
    CONVERSATION[value] ??
    INTEGRATION[value] ??
    PLAYBOOK[value] ??
    STALE[value] ??
    null
  );
}

export function statusWord(state: StatusState, locale: "de" | "en"): string {
  return STATUS_WORDS[locale][state];
}
