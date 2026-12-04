import type { LucideIcon } from "lucide-react";
import { Check, Circle, Hand, Hourglass, Loader2, Square, X } from "lucide-react";

/**
 * One status vocabulary for the Cockpit and the desktop windows. Every surface that shows
 * the state of a turn, a run, a task run, a plan or an integration maps its raw status
 * through one of the `from*` functions below and shows the label, tone and icon of the
 * resulting state. Raw statuses never reach a sentence.
 */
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

export const STATUS_TONE: Record<StatusState, StatusTone> = {
  preparing: "info",
  running: "info",
  you: "accent",
  service: "warn",
  done: "ok",
  failed: "error",
  stopped: "neutral",
};

/** How the marker of a state moves: a pulsing dot, a spinner, or still. */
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

export const STATUS_WORDS = {
  de: {
    preparing: "Bereitet vor",
    running: "Läuft",
    you: "Wartet auf dich",
    service: "Wartet auf einen Dienst",
    done: "Fertig",
    failed: "Fehlgeschlagen",
    stopped: "Gestoppt",
  },
  en: {
    preparing: "Preparing",
    running: "Running",
    you: "Waiting for you",
    service: "Waiting on a service",
    done: "Done",
    failed: "Failed",
    stopped: "Stopped",
  },
} as const satisfies Record<"de" | "en", Record<StatusState, string>>;

/** Phase labels of a chat turn, shown beside the rail. */
export const TURN_PHASES = ["context", "thinking", "step", "writing", "you"] as const;
export type TurnPhase = (typeof TURN_PHASES)[number];

export const TURN_PHASE_WORDS = {
  de: {
    context: "Kontext laden",
    thinking: "Modell denkt",
    step: "Schritt {step}/{total} · {name}",
    writing: "Schreibt",
    you: "Wartet auf dich",
  },
  en: {
    context: "Loading context",
    thinking: "Thinking",
    step: "Step {step}/{total} · {name}",
    writing: "Writing",
    you: "Waiting for you",
  },
} as const satisfies Record<"de" | "en", Record<TurnPhase, string>>;

/** The state of one step on a step graph or a status rail. */
export type StepState = "done" | "active" | "pending" | "waiting" | "failed";

/** States in which something is still happening or still expected to happen. */
export function isOpenState(state: StatusState): boolean {
  return state === "preparing" || state === "running" || state === "you" || state === "service";
}

/** States in which the system itself is busy; a person need not act. */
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

/** An execution status (`/v1/executions`). Unknown statuses return null. */
export function fromExecution(status: string | null | undefined): StatusState | null {
  if (!status) return null;
  return EXECUTION[status.toLowerCase()] ?? null;
}

export type WaitingPartyLike = "you" | "budget" | "ai_access" | string;

/**
 * A task run state. `waiting` depends on who the run waits for: a person (`you`) or a
 * service such as the AI budget or AI access. Without a known party, a waiting run waits
 * for a person. `result_ready` always waits for the person to confirm the result.
 */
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

/** A conversation status or chat outcome. */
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

/** The health of an integration. */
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

/** The status of a playbook (the plan of a task run or a guided chat). */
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

/** A chat turn: what the live stream last said. */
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

/**
 * Any status string from the engine, tried against every family. Used where a surface only
 * has a raw status and no family, such as a generic status badge.
 */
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
