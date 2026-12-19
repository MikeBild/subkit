import {
  TAKEOVER_INPUTS_PER_SECOND,
  type TakeoverFrame,
  type TakeoverInput,
} from "@shared/device/takeover.ts";
import {
  createTakeoverKeys,
  createTakeoverSeal,
  type TakeoverSeal,
  takeoverSealAvailable,
  unpackTakeoverFrame,
} from "@shared/device/takeover-seal.ts";

export const DEVICE_ANSWER_MS = 10_000;

export type TakeoverPhase =
  | "connecting"
  | "live"
  | "lost"
  | "replaced"
  | "ended"
  | "elsewhere"
  | "insecure";

export interface TakeoverStreamFrame {
  event: string;
  data: string;
}

export interface WebTakeoverPort {
  join(publicKey: string): Promise<{ command_id: string; viewer_id: string } | null>;
  watch(viewerId: string, signal: AbortSignal): AsyncIterable<TakeoverStreamFrame>;
  send(viewerId: string, sealed: Uint8Array): Promise<void>;
}

export interface WebTakeoverEvents {
  phase(phase: TakeoverPhase): void;
  frame(frame: TakeoverFrame): void;
}

export interface WebTakeover {
  readonly done: Promise<void>;
  input(input: TakeoverInput): void;
  close(): void;
}

function field(data: string, name: string): string | null {
  try {
    const value = (JSON.parse(data) as Record<string, unknown>)[name];
    return typeof value === "string" ? value : null;
  } catch {
    return null;
  }
}

const bytesOf = (base64: string) =>
  Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));

export function mergeInputs(queue: readonly TakeoverInput[]): TakeoverInput[] {
  const merged: TakeoverInput[] = [];
  for (const input of queue) {
    const last = merged.at(-1);
    if (
      input.type === "pointer" &&
      input.action === "move" &&
      last?.type === "pointer" &&
      last.action === "move"
    )
      merged[merged.length - 1] = input;
    else merged.push(input);
  }
  return merged;
}

export function openWebTakeover(port: WebTakeoverPort, events: WebTakeoverEvents): WebTakeover {
  const abort = new AbortController();
  let viewer: string | null = null;
  let seal: TakeoverSeal | null = null;
  let live = false;
  let queue: TakeoverInput[] = [];
  let sending = false;

  const stop = (phase: TakeoverPhase | null) => {
    if (abort.signal.aborted) return;
    live = false;
    queue = [];
    abort.abort();
    if (phase) events.phase(phase);
  };

  const pump = async () => {
    if (sending) return;
    sending = true;
    try {
      while (live && seal && viewer && queue.length > 0) {
        const batch = mergeInputs(queue).slice(0, TAKEOVER_INPUTS_PER_SECOND);
        queue = mergeInputs(queue).slice(batch.length);
        const sealed = await seal.seal(new TextEncoder().encode(JSON.stringify(batch)));
        await port.send(viewer, sealed);
      }
    } catch {
      stop("lost");
    } finally {
      sending = false;
    }
  };

  const run = async () => {
    if (!takeoverSealAvailable()) return stop("insecure");
    events.phase("connecting");
    const keys = await createTakeoverKeys();
    const joined = await port.join(keys.public_key);
    if (abort.signal.aborted) return;
    if (!joined) return stop("elsewhere");
    viewer = joined.viewer_id;
    const silent = setTimeout(() => stop("elsewhere"), DEVICE_ANSWER_MS);
    try {
      for await (const message of port.watch(joined.viewer_id, abort.signal)) {
        if (abort.signal.aborted) return;
        if (message.event === "replaced" || message.event === "ended") return stop(message.event);
        if (message.event === "device_key") {
          clearTimeout(silent);
          seal = await createTakeoverSeal({
            side: "viewer",
            keys,
            peer_public_key: field(message.data, "public_key") ?? "",
            command_id: joined.command_id,
            viewer_id: joined.viewer_id,
          });
        }
        if (message.event !== "frame" || !seal) continue;
        const opened = await seal.open(bytesOf(field(message.data, "sealed") ?? ""));
        const frame = opened && unpackTakeoverFrame(opened);
        if (!frame || abort.signal.aborted) continue;
        events.frame(frame);
        if (!live) {
          live = true;
          events.phase("live");
        }
      }
      stop("lost");
    } finally {
      clearTimeout(silent);
    }
  };

  return {
    done: run().catch(() => stop("lost")),
    input(input) {
      if (!live) return;
      queue.push(input);
      void pump();
    },
    close: () => stop(null),
  };
}
