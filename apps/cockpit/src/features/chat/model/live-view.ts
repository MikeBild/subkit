import type { DeviceCommandKind } from "@shared/device/protocol.ts";
import { DeviceCommandKindSchema } from "@shared/device/protocol.ts";
import {
  type TakeoverFrame,
  TakeoverFrameSchema,
  type TakeoverInput,
} from "@shared/device/takeover.ts";
import { deviceKindOf } from "@/lib/tool-presentation";
import { outputWasStopped } from "./stopped-output";

export const DESKTOP_LIVE_PROTOCOL = 8;

const STATUSES = [
  "running",
  "asking",
  "typing",
  "handover",
  "stopped",
  "lost",
  "finished",
] as const;
export type LiveStatus = (typeof STATUSES)[number];

const STEP_STATUSES = [
  "queued",
  "running",
  "done",
  "waiting",
  "refused",
  "failed",
  "stopped",
  "notRun",
] as const;
export type LiveStepStatus = (typeof STEP_STATUSES)[number];

export interface LiveStep {
  id: string;
  kind: DeviceCommandKind;
  host: string | null;
  reason?: string;
  status: LiveStepStatus;
}

export interface LiveSession {
  sessionId: string;
  capability: "browser" | "computer";
  status: LiveStatus;
  app: string | null;
  appAsk: string | null;
  page: { url: string; title: string | null } | null;
  steps: LiveStep[];
  image: { version: number; at: number } | null;
  imageMissing: "secure_focus" | "unavailable" | null;
  injection: boolean;
  stoppable: boolean;
}

export interface DesktopLiveBridge {
  state(): Promise<LiveSession | null>;
  onState(listener: (live: LiveSession | null) => void): () => void;
  image(): Promise<{ version: number; png: Uint8Array } | null>;
  stop(sessionId: string): Promise<void>;
  handBack(sessionId: string): Promise<void>;
  onFrame(listener: (sessionId: string, frame: TakeoverFrame) => void): () => void;
  input(sessionId: string, input: TakeoverInput): Promise<void>;
}

type Bag = Record<string, unknown>;

const bag = (value: unknown): Bag | null =>
  value !== null && typeof value === "object" ? (value as Bag) : null;

const text = (value: unknown, max = 300): string | null =>
  typeof value === "string" && value.trim() !== "" ? value.trim().slice(0, max) : null;

const oneOf = <T extends string>(values: readonly T[], value: unknown): T | null =>
  values.find((item) => item === value) ?? null;

export function hostOf(url: string | null): string | null {
  if (url === null || !URL.canParse(url)) return null;
  return new URL(url).host.replace(/^www\./u, "") || null;
}

function stepOf(value: unknown): LiveStep[] {
  const step = bag(value);
  const id = text(step?.id);
  const kind = DeviceCommandKindSchema.safeParse(step?.kind);
  const status = oneOf(STEP_STATUSES, step?.status);
  if (id === null || !kind.success || status === null) return [];
  const target = text(step?.target, 2000);
  const reason = kind.data.endsWith(".handover") ? target : null;
  return [
    { id, kind: kind.data, host: hostOf(target), ...(reason === null ? {} : { reason }), status },
  ];
}

export function parseLive(value: unknown): LiveSession | null {
  const live = bag(value);
  const sessionId = text(live?.session_id);
  const status = oneOf(STATUSES, live?.status);
  const capability = oneOf(["browser", "computer"] as const, live?.capability);
  if (!live || sessionId === null || status === null || capability === null) return null;
  const page = bag(live.page);
  const url = text(page?.url, 2000);
  const image = bag(live.image);
  return {
    sessionId,
    status,
    capability,
    app: capability === "computer" ? text(live.target) : null,
    appAsk: status === "asking" ? text(live.app_ask) : null,
    page: url !== null && hostOf(url) !== null ? { url, title: text(page?.title) } : null,
    steps: Array.isArray(live.steps) ? live.steps.flatMap(stepOf) : [],
    image:
      typeof image?.version === "number" && typeof image.at === "number"
        ? { version: image.version, at: image.at }
        : null,
    imageMissing: oneOf(["secure_focus", "unavailable"] as const, live.image_missing),
    injection: live.injection === true,
    stoppable: live.stoppable === true,
  };
}

export function desktopLiveBridgeOf(candidate: unknown): DesktopLiveBridge | null {
  const bridge = bag(candidate);
  const live = bag(bridge?.live);
  if (!bridge || !live) return null;
  if (typeof bridge.protocolVersion !== "number" || bridge.protocolVersion < DESKTOP_LIVE_PROTOCOL)
    return null;
  const { state, onState, image, stop, handBack, onFrame, input } = live;
  if (
    typeof state !== "function" ||
    typeof onState !== "function" ||
    typeof image !== "function" ||
    typeof stop !== "function" ||
    typeof handBack !== "function" ||
    typeof onFrame !== "function" ||
    typeof input !== "function"
  )
    return null;
  return {
    state: async () => parseLive(await state.call(live)),
    onState: (listener) => {
      const off: unknown = onState.call(live, (value: unknown) => listener(parseLive(value)));
      return typeof off === "function" ? () => void off() : () => {};
    },
    image: async () => {
      const value = bag(await image.call(live));
      return typeof value?.version === "number" && value.png instanceof Uint8Array
        ? { version: value.version, png: value.png }
        : null;
    },
    stop: async (sessionId) => {
      await stop.call(live, sessionId);
    },
    handBack: async (sessionId) => {
      await handBack.call(live, sessionId);
    },
    onFrame: (listener) => {
      const off: unknown = onFrame.call(live, (sessionId: unknown, value: unknown) => {
        const frame = TakeoverFrameSchema.safeParse(value);
        if (typeof sessionId === "string" && frame.success) listener(sessionId, frame.data);
      });
      return typeof off === "function" ? () => void off() : () => {};
    },
    input: async (sessionId, value) => {
      await input.call(live, sessionId, value);
    },
  };
}

export function handoverEndedWithoutYou(live: LiveSession): boolean {
  if (live.status === "handover") return false;
  const last = live.steps.filter((step) => step.kind.endsWith(".handover")).at(-1);
  return last?.status === "failed";
}

export interface LiveStepGroup extends LiveStep {
  count: number;
}

export function groupSteps(steps: readonly LiveStep[]): LiveStepGroup[] {
  const groups: LiveStepGroup[] = [];
  for (const step of steps) {
    const last = groups.at(-1);
    if (last && last.kind === step.kind && last.host === step.host && last.status === step.status)
      groups[groups.length - 1] = { ...last, id: step.id, count: last.count + 1 };
    else groups.push({ ...step, count: 1 });
  }
  return groups;
}

export interface AutoOpen {
  opened: string | null;
  dismissed: string | null;
}

export function shouldOpenLive(
  live: LiveSession | null,
  conversationId: string | null,
  seen: AutoOpen,
  docked: boolean,
): boolean {
  if (!live || conversationId === null || live.sessionId !== conversationId || !docked)
    return false;
  if (live.status === "finished" || live.status === "stopped") return false;
  return seen.opened !== conversationId && seen.dismissed !== conversationId;
}

export interface DeviceCall {
  id: string;
  tool: string;
  input?: unknown;
  output?: unknown;
  confirmation_state: string | null;
  outcome: string | null;
}

export interface RunningCall {
  callId: string;
  toolName: string | null;
  done: boolean;
}

function callStatus(call: DeviceCall): LiveStepStatus {
  if (call.outcome === "ok") return "done";
  if (outputWasStopped(call.output)) return "stopped";
  if (call.outcome === "error") return "failed";
  if (call.outcome === "expired" && call.tool.endsWith("_handover")) return "failed";
  if (call.outcome === "denied" || call.outcome === "expired") return "refused";
  return call.confirmation_state === "pending" ? "waiting" : "running";
}

function callPage(call: DeviceCall): LiveSession["page"] {
  const output = bag(call.output);
  const data = bag(output?.data) ?? output;
  const url = text(data?.url, 2000);
  return url !== null && hostOf(url) !== null ? { url, title: text(data?.title) } : null;
}

function callsStatus(steps: readonly LiveStep[], busy: boolean): LiveStatus {
  const last = steps.at(-1);
  if (last?.status === "waiting") return "asking";
  if (last?.status === "running" && last.kind.endsWith(".handover")) return "handover";
  if (busy) return "running";
  return last?.status === "stopped" ? "stopped" : "finished";
}

export function liveFromCalls(
  conversationId: string,
  calls: readonly DeviceCall[],
  running: readonly RunningCall[],
  busy: boolean,
): LiveSession | null {
  const steps: LiveStep[] = [];
  let page: LiveSession["page"] = null;
  for (const call of calls) {
    const kind = deviceKindOf(call.tool);
    if (kind === null) continue;
    page = callPage(call) ?? page;
    const host = hostOf(text(bag(call.input)?.url, 2000)) ?? hostOf(page?.url ?? null);
    const reason = kind.endsWith(".handover") ? text(bag(call.input)?.reason) : null;
    steps.push({
      id: call.id,
      kind,
      host,
      ...(reason === null ? {} : { reason }),
      status: callStatus(call),
    });
  }
  for (const call of running) {
    const kind = deviceKindOf(call.toolName);
    if (kind === null || steps.some((step) => step.id === call.callId)) continue;
    const host = hostOf(page?.url ?? null);
    steps.push({ id: call.callId, kind, host, status: call.done ? "done" : "running" });
  }
  const last = steps.at(-1);
  if (!last) return null;
  return {
    sessionId: conversationId,
    capability: last.kind.startsWith("browser.") ? "browser" : "computer",
    status: callsStatus(steps, busy),
    app: null,
    appAsk: null,
    page,
    steps,
    image: null,
    imageMissing: null,
    injection: false,
    stoppable: busy,
  };
}
