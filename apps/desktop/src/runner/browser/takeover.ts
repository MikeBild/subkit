import {
  TAKEOVER_INPUTS_PER_SECOND,
  TAKEOVER_MAX_FPS,
  type TakeoverFrame,
  type TakeoverInput,
} from "@shared/device/takeover.ts";
import type { FocusedField } from "./field-kind.ts";
import {
  heldButton,
  type PageSize,
  type PointerButton,
  streamEvent,
  streamMessages,
} from "./takeover-wire.ts";

export const FIRST_IMAGE_MS = 10_000;
export const FIRST_IMAGE_ATTEMPTS = 3;

export interface StreamSocket {
  send(message: string): void;
  close(): void;
  onMessage(listener: (data: unknown) => void): void;
  onClose(listener: () => void): void;
}

export interface StreamAccess {
  open(signal: AbortSignal): Promise<number | null>;
  close(): Promise<void>;
  navigate(tool: "agent_browser_back" | "agent_browser_reload", signal: AbortSignal): Promise<void>;
  focusedField(signal: AbortSignal): Promise<FocusedField | null>;
}

export interface TakeoverOptions {
  readonly stream: StreamAccess;
  connect(url: string): StreamSocket;
  frame(frame: TakeoverFrame): void;
  lost(): void;
  now(): number;
  readonly first_image_ms?: number;
}

export type InputAnswer = "sent" | "not_ready" | "too_fast" | "ended";

export interface Takeover {
  start(): Promise<boolean>;
  input(input: TakeoverInput): InputAnswer;
  focusedField(): Promise<FocusedField | null>;
  end(): Promise<void>;
}

export function createTakeover(options: TakeoverOptions): Takeover {
  const abort = new AbortController();
  let socket: StreamSocket | null = null;
  let size: PageSize | null = null;
  let url: string | null = null;
  let held: PointerButton | null = null;
  let ended: Promise<void> | null = null;
  let waiting: ReturnType<typeof setTimeout> | undefined;
  let budget = { second: 0, used: 0 };

  const tooFast = () => {
    const second = Math.floor(options.now() / 1000);
    if (budget.second !== second) budget = { second, used: 0 };
    budget.used += 1;
    return budget.used > TAKEOVER_INPUTS_PER_SECOND;
  };

  const receive = (current: StreamSocket, data: unknown) => {
    const event = streamEvent(data);
    if (event === null || ended !== null || socket !== current) return;
    if (event.type === "url") {
      url = event.url.slice(0, 2000);
      return;
    }
    if (event.type === "frame") {
      clearTimeout(waiting);
      size = event.size;
      options.frame({ seq: event.seq, jpeg: event.jpeg, ...event.size, url });
    }
    current.send(JSON.stringify({ type: "ack", seq: event.seq }));
  };

  const connect = (url: string, attempt: number) => {
    const current = options.connect(url);
    socket = current;
    current.onMessage((data) => receive(current, data));
    current.onClose(() => {
      if (ended !== null || socket !== current) return;
      clearTimeout(waiting);
      size = null;
      options.lost();
    });
    waiting = setTimeout(() => {
      if (ended !== null || socket !== current) return;
      socket = null;
      current.close();
      if (attempt < FIRST_IMAGE_ATTEMPTS) connect(url, attempt + 1);
      else options.lost();
    }, options.first_image_ms ?? FIRST_IMAGE_MS);
  };

  const end = () => {
    ended ??= (async () => {
      clearTimeout(waiting);
      abort.abort();
      socket?.close();
      socket = null;
      size = null;
      await options.stream.close();
    })();
    return ended;
  };

  return {
    async start() {
      const port = await options.stream.open(abort.signal);
      if (port === null || ended !== null) {
        await options.stream.close();
        return false;
      }
      connect(`ws://127.0.0.1:${port}/?pacing=ack&maxFps=${TAKEOVER_MAX_FPS}`, 1);
      return true;
    },
    input(input) {
      if (ended !== null) return "ended";
      if (socket === null || size === null) return "not_ready";
      if (tooFast()) return "too_fast";
      if (input.type === "back" || input.type === "reload") {
        options.stream.navigate(`agent_browser_${input.type}`, abort.signal).catch(() => {
          if (ended === null) options.lost();
        });
        return "sent";
      }
      for (const message of streamMessages(input, size, held)) socket.send(JSON.stringify(message));
      held = heldButton(held, input);
      return "sent";
    },
    focusedField: () => options.stream.focusedField(abort.signal),
    end,
  };
}
