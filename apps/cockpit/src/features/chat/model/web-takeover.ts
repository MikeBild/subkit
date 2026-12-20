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
export const JOIN_RETRY_MS = 1_500;
export const JOIN_TRIES = 20;
const DEVICE_TRIES = 3;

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

export interface JoinedTakeover {
  command_id: string;
  viewer_id: string;
}

export interface WebTakeoverPort {
  join(publicKey: string): Promise<JoinedTakeover | "not_yet" | null>;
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

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function openWebTakeover(
  port: WebTakeoverPort,
  events: WebTakeoverEvents,
  timing: { pause: (ms: number) => Promise<void>; answerMs: number } = {
    pause: wait,
    answerMs: DEVICE_ANSWER_MS,
  },
): WebTakeover {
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

  const joinWhenReady = async (publicKey: string): Promise<JoinedTakeover | null> => {
    for (let tries = 1; tries <= JOIN_TRIES && !abort.signal.aborted; tries += 1) {
      const joined = await port.join(publicKey);
      if (joined !== "not_yet") return joined;
      await timing.pause(JOIN_RETRY_MS);
    }
    return null;
  };

  const follow = async (): Promise<"silent" | "done"> => {
    const keys = await createTakeoverKeys();
    const joined = await joinWhenReady(keys.public_key);
    if (abort.signal.aborted) return "done";
    if (!joined) {
      stop("elsewhere");
      return "done";
    }
    viewer = joined.viewer_id;
    seal = null;
    const attempt = new AbortController();
    let answered = false;
    const silent = setTimeout(() => attempt.abort(), timing.answerMs);
    const signal = AbortSignal.any([abort.signal, attempt.signal]);
    try {
      for await (const message of port.watch(joined.viewer_id, signal)) {
        if (signal.aborted) break;
        if (message.event === "replaced" || message.event === "ended") {
          stop(message.event);
          return "done";
        }
        if (message.event === "device_key") {
          answered = true;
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
        if (!frame || signal.aborted) continue;
        events.frame(frame);
        if (!live) {
          live = true;
          events.phase("live");
        }
      }
    } catch (error) {
      if (!attempt.signal.aborted) throw error;
    } finally {
      clearTimeout(silent);
    }
    if (attempt.signal.aborted && !answered) return "silent";
    stop("lost");
    return "done";
  };

  const run = async () => {
    if (!takeoverSealAvailable()) return stop("insecure");
    events.phase("connecting");
    for (let tries = 1; tries <= DEVICE_TRIES; tries += 1) if ((await follow()) === "done") return;
    stop("elsewhere");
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
