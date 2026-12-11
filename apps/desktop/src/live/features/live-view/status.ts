import type { Tone } from "@ui/atoms/pill";
import {
  STATUS_MOTION,
  STATUS_PILL_TONE,
  STATUS_TONE,
  type StatusState,
} from "@ui/lib/status-vocabulary";
import type { StepState } from "@ui/organisms/step-graph";
import type { LiveStatus, StepStatus } from "../../../shared/local/live-view-model.ts";

const SESSION: Record<LiveStatus, StatusState> = {
  idle: "stopped",
  running: "running",
  asking: "you",
  typing: "you",
  handover: "you",
  stopped: "stopped",
  lost: "service",
  finished: "done",
};

const STEP: Record<StepStatus, StatusState> = {
  queued: "preparing",
  running: "running",
  waiting: "you",
  done: "done",
  refused: "failed",
  failed: "failed",
  stopped: "stopped",
  notRun: "stopped",
};

const RAIL: Record<StepStatus, StepState> = {
  queued: "pending",
  running: "active",
  waiting: "waiting",
  done: "done",
  refused: "failed",
  failed: "failed",
  stopped: "pending",
  notRun: "pending",
};

export function sessionState(status: LiveStatus): StatusState {
  return SESSION[status];
}

export function stepState(status: StepStatus): StatusState {
  return STEP[status];
}

export function railStepState(status: StepStatus): StepState {
  return RAIL[status];
}

export function pillTone(state: StatusState): Tone {
  return STATUS_PILL_TONE[STATUS_TONE[state]];
}

export function moves(state: StatusState): boolean {
  return STATUS_MOTION[state] !== "none";
}
