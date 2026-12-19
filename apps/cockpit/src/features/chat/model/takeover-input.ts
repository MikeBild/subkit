import {
  TAKEOVER_KEYS,
  TAKEOVER_TEXT_MAX,
  type TakeoverInput,
  type TakeoverKey,
} from "@shared/device/takeover.ts";

export const TAP_SLOP_PX = 8;
export const MOVE_INTERVAL_MS = 50;

export interface Area {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

const inside = (value: number) => Math.min(1, Math.max(0, value));

export function pointIn(area: Area, clientX: number, clientY: number): Point {
  return {
    x: inside((clientX - area.left) / Math.max(1, area.width)),
    y: inside((clientY - area.top) / Math.max(1, area.height)),
  };
}

const BUTTONS = ["left", "middle", "right"] as const;

const REPEAT_MS = 500;
const REPEAT_PX = 5;

export interface PressedAt {
  button: number;
  x: number;
  y: number;
  at: number;
  clicks: number;
}

export function nextPress(last: PressedAt | null, press: Omit<PressedAt, "clicks">): PressedAt {
  const repeats =
    last !== null &&
    last.button === press.button &&
    press.at - last.at <= REPEAT_MS &&
    Math.hypot(press.x - last.x, press.y - last.y) <= REPEAT_PX;
  return { ...press, clicks: repeats ? (last.clicks % 3) + 1 : 1 };
}

export function pointerInput(
  action: "move" | "down" | "up",
  point: Point,
  button = 0,
  clicks = 1,
): TakeoverInput {
  return {
    type: "pointer",
    action,
    ...point,
    button: BUTTONS[button] ?? "left",
    clicks: Math.min(3, Math.max(1, clicks)),
  };
}

const bounded = (value: number) => Math.min(5000, Math.max(-5000, Math.round(value)));

export function wheelInput(point: Point, dx: number, dy: number): TakeoverInput {
  return { type: "wheel", ...point, dx: bounded(dx), dy: bounded(dy) };
}

export function keyInput(event: {
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}): TakeoverInput | null {
  if (event.ctrlKey || event.metaKey || event.altKey || event.key === "Escape") return null;
  const key = TAKEOVER_KEYS.find((item): item is TakeoverKey => item === event.key);
  return key ? { type: "key", key, shift: event.shiftKey } : null;
}

export function textInputs(text: string): TakeoverInput[] {
  const characters = [...text];
  const inputs: TakeoverInput[] = [];
  let part = "";
  for (const character of characters) {
    if (part.length + character.length > TAKEOVER_TEXT_MAX) {
      inputs.push({ type: "text", text: part });
      part = "";
    }
    part += character;
  }
  if (part !== "") inputs.push({ type: "text", text: part });
  return inputs;
}
