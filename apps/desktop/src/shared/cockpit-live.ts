import type { DeviceCommandKind } from "@shared/device/protocol.ts";
import {
  type ImageMissing,
  type LiveCapability,
  type LiveError,
  type LivePage,
  type LiveSource,
  type LiveState,
  type LiveStatus,
  type StepStatus,
  stopAvailable,
} from "./local/live-view-model.ts";

export const COCKPIT_LIVE_STEPS = 50;

export interface CockpitLive {
  session_id: string;
  source: LiveSource;
  capability: LiveCapability;
  status: LiveStatus;
  target: string;
  app_ask: string | null;
  page: LivePage | null;
  steps: { id: string; kind: DeviceCommandKind; target: string; status: StepStatus }[];
  image: { version: number; at: number } | null;
  image_missing: ImageMissing | null;
  injection: boolean;
  error: LiveError | null;
  stoppable: boolean;
}

export interface CockpitImage {
  version: number;
  png: Uint8Array;
}

export function cockpitLive(state: LiveState, image_at: number | null): CockpitLive | null {
  if (state.session_id === null || state.status === "idle") return null;
  return {
    session_id: state.session_id,
    source: state.source,
    capability: state.capability,
    status: state.status,
    target: state.target,
    app_ask: state.app_ask,
    page: state.page,
    steps: state.steps.slice(-COCKPIT_LIVE_STEPS).map(({ command_id, ...step }) => ({
      id: command_id,
      ...step,
    })),
    image:
      state.screenshot > 0 && image_at !== null
        ? { version: state.screenshot, at: image_at }
        : null,
    image_missing: state.image_missing,
    injection: state.injection,
    error: state.error,
    stoppable: stopAvailable(state),
  };
}

export function liveChatHref(state: Pick<LiveState, "session_id" | "source">): string | undefined {
  if (state.session_id === null) return undefined;
  const id = encodeURIComponent(state.session_id);
  if (state.source === "chat") return `/cockpit/chat/${id}`;
  return state.source === "task" ? `/cockpit/task-runs/${id}` : undefined;
}
