import { FILE_DIALOG_REFUSAL } from "@shared/device/computer.ts";
import type { LocalConfirmation } from "@shared/device/confirmation.ts";
import {
  capabilityOfKind,
  type DeviceCommandKind,
  type DeviceResult,
} from "@shared/device/protocol.ts";

export const LIVE_CAPABILITIES = ["browser", "computer"] as const;
export type LiveCapability = (typeof LIVE_CAPABILITIES)[number];

export const LIVE_SOURCES = ["chat", "schedule", "task"] as const;
export type LiveSource = (typeof LIVE_SOURCES)[number];

export type LiveStatus =
  | "idle"
  | "running"
  | "asking"
  | "typing"
  | "handover"
  | "stopped"
  | "lost"
  | "finished";

export type StepStatus =
  | "queued"
  | "running"
  | "done"
  | "waiting"
  | "refused"
  | "failed"
  | "stopped"
  | "notRun";

export type LiveError = "privateSuggested" | "fileDialog";

export const IMAGE_MISSING = ["secure_focus", "unavailable"] as const;
export type ImageMissing = (typeof IMAGE_MISSING)[number];

export interface LivePage {
  url: string;
  title: string | null;
}

export interface LiveStep {
  command_id: string;
  kind: DeviceCommandKind;
  target: string;
  status: StepStatus;
}

export interface LiveAsk {
  command_id: string;
  confirmation_id: string;
  confirmation: LocalConfirmation;
  asked_at: number;
}

export interface LiveState {
  session_id: string | null;
  capability: LiveCapability;
  source: LiveSource;
  target: string;
  status: LiveStatus;
  steps: LiveStep[];
  ask: LiveAsk | null;
  app_ask: string | null;
  injection: boolean;
  screenshot: number;
  image_missing: ImageMissing | null;
  page: LivePage | null;
  error: LiveError | null;
}

export const INITIAL_LIVE: LiveState = {
  session_id: null,
  capability: "computer",
  source: "chat",
  target: "",
  status: "idle",
  steps: [],
  ask: null,
  app_ask: null,
  injection: false,
  screenshot: 0,
  image_missing: null,
  page: null,
  error: null,
};

interface StepRef {
  command_id: string;
  kind: DeviceCommandKind;
  target: string;
}

export type LiveEvent =
  | {
      type: "started";
      session_id: string;
      capability: LiveCapability;
      source: LiveSource;
      target: string;
    }
  | ({ type: "queued" } & StepRef)
  | ({ type: "running" } & StepRef)
  | { type: "result"; command_id: string; result: DeviceResult }
  | {
      type: "asked";
      command_id: string;
      confirmation_id: string;
      confirmation: LocalConfirmation;
      at: number;
    }
  | { type: "handover"; command_id: string }
  | { type: "app_ask"; command_id: string; app: string }
  | { type: "screenshot" }
  | { type: "no_image"; reason: ImageMissing }
  | { type: "page"; url: string; title: string | null }
  | { type: "injection" }
  | { type: "owner_typing" }
  | { type: "owner_idle" }
  | { type: "device_lost" }
  | { type: "reconnected" }
  | { type: "finished" };

export type LiveCommand = { type: "stop" } | { type: "hand_back" };

export type LiveEffect = { kind: "stop" } | { kind: "hand_back"; command_id: string };

const ACTIVE: readonly LiveStatus[] = ["running", "asking", "typing", "handover"];

export function isActive(state: LiveState): boolean {
  return ACTIVE.includes(state.status);
}

export function stopAvailable(state: LiveState): boolean {
  return isActive(state) || state.status === "lost";
}

export function overlayVisible(state: LiveState): boolean {
  return state.capability === "computer" && isActive(state);
}

function withStep(state: LiveState, step: StepRef, status: StepStatus): LiveStep[] {
  const found = state.steps.some((item) => item.command_id === step.command_id);
  if (!found)
    return [
      ...state.steps,
      { command_id: step.command_id, kind: step.kind, target: step.target, status },
    ];
  return state.steps.map((item) =>
    item.command_id === step.command_id ? { ...item, status } : item,
  );
}

function mark(state: LiveState, commandId: string, status: StepStatus): LiveStep[] {
  return state.steps.map((item) => (item.command_id === commandId ? { ...item, status } : item));
}

function skipQueued(steps: LiveStep[]): LiveStep[] {
  return steps.map((item) => (item.status === "queued" ? { ...item, status: "notRun" } : item));
}

function closeOpen(steps: LiveStep[]): LiveStep[] {
  return skipQueued(steps).map((item) =>
    item.status === "running" || item.status === "waiting" ? { ...item, status: "stopped" } : item,
  );
}

function stopLive(state: LiveState): LiveState {
  if (!stopAvailable(state)) return state;
  return {
    ...state,
    status: "stopped",
    ask: null,
    app_ask: null,
    steps: closeOpen(state.steps),
  };
}

function endLive(state: LiveState, steps: LiveStep[]): LiveState {
  return { ...state, status: "finished", ask: null, app_ask: null, steps: closeOpen(steps) };
}

function endsHandover(state: LiveState, commandId: string): boolean {
  return (
    state.status === "handover" &&
    state.steps.some((item) => item.command_id === commandId && item.status === "waiting")
  );
}

function applyResult(state: LiveState, commandId: string, result: DeviceResult): LiveState {
  if (endsHandover(state, commandId))
    return applyResult({ ...state, status: "running" }, commandId, result);
  switch (result.status) {
    case "done":
      return { ...state, steps: mark(state, commandId, "done") };
    case "failed":
      return { ...state, steps: mark(state, commandId, "failed") };
    case "confirmation_required":
      return { ...state, steps: mark(state, commandId, "waiting") };
    case "stopped":
      return stopLive(state);
    case "refused":
      if (result.code === "stopped") return stopLive(state);
      if (result.code === "private_address")
        return { ...endLive(state, mark(state, commandId, "refused")), error: "privateSuggested" };
      if (result.code === "blocked_app" && result.detail === FILE_DIALOG_REFUSAL.en)
        return { ...state, steps: mark(state, commandId, "refused"), error: "fileDialog" };
      if (result.code === "stale" && state.ask?.command_id === commandId) return state;
      return { ...state, steps: mark(state, commandId, "refused") };
  }
}

export function resumesLive(state: LiveState, event: LiveEvent): boolean {
  return event.type === "running" && state.status === "finished";
}

function resumed(state: LiveState, step: StepRef): LiveState {
  return {
    ...INITIAL_LIVE,
    session_id: state.session_id,
    source: state.source,
    capability: capabilityOfKind(step.kind) === "browser" ? "browser" : "computer",
    target: step.target,
    status: "running",
    steps: withStep(INITIAL_LIVE, step, "running"),
  };
}

export function reduceLive(state: LiveState, event: LiveEvent): LiveState {
  if (event.type === "started")
    return {
      ...INITIAL_LIVE,
      session_id: event.session_id,
      capability: event.capability,
      source: event.source,
      target: event.target,
      status: "running",
    };
  if (state.status === "idle") return state;
  switch (event.type) {
    case "screenshot":
      return { ...state, screenshot: state.screenshot + 1, image_missing: null };
    case "no_image":
      return { ...state, image_missing: event.reason };
    case "page":
      return { ...state, page: { url: event.url, title: event.title } };
    case "injection":
      return { ...state, injection: true };
    case "reconnected":
      return state.status === "lost"
        ? { ...state, status: state.ask || state.app_ask ? "asking" : "running" }
        : state;
    case "owner_idle":
      return state.status === "typing" ? { ...state, status: "running" } : state;
    case "owner_typing":
      return state.status === "running" ? { ...state, status: "typing" } : state;
  }
  if (event.type === "finished")
    return isActive(state) || state.status === "lost" ? endLive(state, state.steps) : state;
  if (event.type === "running" && resumesLive(state, event)) return resumed(state, event);
  if (!isActive(state)) return state;
  switch (event.type) {
    case "queued":
      return state.steps.some((item) => item.command_id === event.command_id)
        ? state
        : { ...state, steps: withStep(state, event, "queued") };
    case "running":
      return {
        ...state,
        ...(state.status === "asking"
          ? { status: "running" as const, ask: null, app_ask: null }
          : {}),
        steps: withStep(state, event, "running"),
      };
    case "result":
      return applyResult(
        state.app_ask === null ? state : { ...state, status: "running", app_ask: null },
        event.command_id,
        event.result,
      );
    case "asked":
      return {
        ...state,
        status: "asking",
        ask: {
          command_id: event.command_id,
          confirmation_id: event.confirmation_id,
          confirmation: event.confirmation,
          asked_at: event.at,
        },
        steps: mark(state, event.command_id, "waiting"),
      };
    case "app_ask":
      return {
        ...state,
        status: "asking",
        app_ask: event.app,
        steps: mark(state, event.command_id, "waiting"),
      };
    case "handover":
      return { ...state, status: "handover", steps: mark(state, event.command_id, "waiting") };
    case "device_lost":
      return { ...state, status: "lost" };
  }
}

export function reduceLiveAll(state: LiveState, events: readonly LiveEvent[]): LiveState {
  return events.reduce(reduceLive, state);
}

export function decideLive(
  state: LiveState,
  command: LiveCommand,
): { state: LiveState; effects: LiveEffect[] } {
  switch (command.type) {
    case "stop": {
      const next = stopLive(state);
      return { state: next, effects: next === state ? [] : [{ kind: "stop" }] };
    }
    case "hand_back": {
      const waiting = state.steps.find((item) => item.status === "waiting");
      if (state.status !== "handover" || !waiting) return { state, effects: [] };
      return {
        state: { ...state, status: "running", steps: mark(state, waiting.command_id, "running") },
        effects: [{ kind: "hand_back", command_id: waiting.command_id }],
      };
    }
  }
}

export interface LiveSnapshot extends LiveState {
  stoppable: boolean;
}

export function liveSnapshot(state: LiveState): LiveSnapshot {
  return { ...state, stoppable: stopAvailable(state) };
}
