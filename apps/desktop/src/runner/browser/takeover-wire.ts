import {
  TAKEOVER_FRAME_MAX_BYTES,
  type TakeoverInput,
  type TakeoverKey,
} from "@shared/device/takeover.ts";
import { z } from "zod";

export interface PageSize {
  readonly width: number;
  readonly height: number;
}

const KEY_CODES: Record<TakeoverKey, number> = {
  Enter: 13,
  Tab: 9,
  Escape: 27,
  Backspace: 8,
  Delete: 46,
  ArrowUp: 38,
  ArrowDown: 40,
  ArrowLeft: 37,
  ArrowRight: 39,
  Home: 36,
  End: 35,
  PageUp: 33,
  PageDown: 34,
};

const SHIFT = 8;

export type PointerButton = Extract<TakeoverInput, { type: "pointer" }>["button"];

export function heldButton(held: PointerButton | null, input: TakeoverInput): PointerButton | null {
  if (input.type !== "pointer" || input.action === "move") return held;
  return input.action === "down" ? input.button : null;
}

const BUTTON_BITS: Record<string, number> = { left: 1, right: 2, middle: 4 };

export function streamMessages(
  input: TakeoverInput,
  size: PageSize,
  held: PointerButton | null = null,
): readonly Record<string, unknown>[] {
  const at = (x: number, y: number) => ({
    x: Math.min(Math.round(x * size.width), size.width - 1),
    y: Math.min(Math.round(y * size.height), size.height - 1),
  });
  switch (input.type) {
    case "pointer": {
      const eventType = { move: "mouseMoved", down: "mousePressed", up: "mouseReleased" } as const;
      return [
        {
          type: "input_mouse",
          eventType: eventType[input.action],
          ...at(input.x, input.y),
          ...(input.action !== "move"
            ? { button: input.button, clickCount: input.clicks }
            : held === null
              ? {}
              : { button: held, buttons: BUTTON_BITS[held] ?? 0 }),
        },
      ];
    }
    case "wheel":
      return [
        {
          type: "input_mouse",
          eventType: "mouseWheel",
          ...at(input.x, input.y),
          deltaX: input.dx,
          deltaY: input.dy,
        },
      ];
    case "text":
      return [...input.text.replace(/\r\n?/gu, "\n")].map((text) =>
        text === "\n" ? keyMessage("keyDown", "Enter", false) : charMessage(text),
      );
    case "key":
      return [
        keyMessage("keyDown", input.key, input.shift),
        keyMessage("keyUp", input.key, input.shift),
      ];
    default:
      return [];
  }
}

function charMessage(text: string): Record<string, unknown> {
  return { type: "input_keyboard", eventType: "char", text };
}

function keyMessage(
  eventType: "keyDown" | "keyUp",
  key: TakeoverKey,
  shift: boolean,
): Record<string, unknown> {
  return {
    type: "input_keyboard",
    eventType,
    key,
    code: key,
    windowsVirtualKeyCode: KEY_CODES[key],
    ...(shift ? { modifiers: SHIFT } : {}),
    ...(eventType === "keyDown" && key === "Enter" ? { text: "\r" } : {}),
  };
}

const StreamFrameSchema = z.object({
  type: z.literal("frame"),
  seq: z.number().int().nonnegative(),
  data: z.string().min(1),
  metadata: z.object({ deviceWidth: z.number().positive(), deviceHeight: z.number().positive() }),
});
const StreamUrlSchema = z.object({ type: z.literal("url"), url: z.string() });
const StreamTabsSchema = z.object({
  type: z.literal("tabs"),
  tabs: z.array(z.object({ active: z.boolean(), url: z.string() })),
});

export type StreamEvent =
  | { readonly type: "frame"; readonly seq: number; readonly jpeg: Uint8Array; size: PageSize }
  | { readonly type: "skipped"; readonly seq: number }
  | { readonly type: "url"; readonly url: string };

export function streamEvent(raw: unknown): StreamEvent | null {
  if (typeof raw !== "string") return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  const frame = StreamFrameSchema.safeParse(value);
  if (frame.success) {
    const jpeg = new Uint8Array(Buffer.from(frame.data.data, "base64"));
    const { deviceWidth, deviceHeight } = frame.data.metadata;
    const size = { width: Math.round(deviceWidth), height: Math.round(deviceHeight) };
    return jpeg.length === 0 || jpeg.length > TAKEOVER_FRAME_MAX_BYTES
      ? { type: "skipped", seq: frame.data.seq }
      : { type: "frame", seq: frame.data.seq, jpeg, size };
  }
  const url = StreamUrlSchema.safeParse(value);
  if (url.success) return { type: "url", url: url.data.url };
  const tabs = StreamTabsSchema.safeParse(value);
  const active = tabs.success ? tabs.data.tabs.find((tab) => tab.active) : undefined;
  return active ? { type: "url", url: active.url } : null;
}
