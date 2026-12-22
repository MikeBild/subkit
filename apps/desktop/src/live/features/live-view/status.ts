import type { Tone } from "@ui/atoms/pill";
import {
  STATUS_MOTION,
  STATUS_PILL_TONE,
  STATUS_TONE,
  type StatusState,
} from "@ui/lib/status-vocabulary";
import type { LiveStatus } from "../../../shared/local/live-view-model.ts";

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

export function sessionState(status: LiveStatus): StatusState {
  return SESSION[status];
}

export function pillTone(state: StatusState): Tone {
  return STATUS_PILL_TONE[STATUS_TONE[state]];
}

export function moves(state: StatusState): boolean {
  return STATUS_MOTION[state] !== "none";
}
