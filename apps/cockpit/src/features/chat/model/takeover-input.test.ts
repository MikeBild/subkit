import { expect, test } from "bun:test";
import { TAKEOVER_TEXT_MAX, TakeoverInputSchema } from "@shared/device/takeover.ts";
import {
  keyInput,
  nextPress,
  pointerInput,
  pointIn,
  textInputs,
  wheelInput,
} from "./takeover-input";

const plain = { shiftKey: false, ctrlKey: false, metaKey: false, altKey: false };

test("a point is a share of the shown image and never leaves it", () => {
  const area = { left: 100, top: 50, width: 400, height: 200 };
  expect(pointIn(area, 300, 150)).toEqual({ x: 0.5, y: 0.5 });
  expect(pointIn(area, 0, 900)).toEqual({ x: 0, y: 1 });
});

test("every input matches the protocol", () => {
  const point = { x: 0.2, y: 0.4 };
  const inputs = [
    pointerInput("down", point, 2, 9),
    pointerInput("move", point),
    wheelInput(point, 0.4, 99_999),
    ...textInputs("p\u00e4€s"),
  ];
  for (const input of inputs) expect(TakeoverInputSchema.safeParse(input).success).toBe(true);
  expect(inputs[0]).toMatchObject({ button: "right", clicks: 3 });
});

test("Escape and shortcuts stay with the Cockpit", () => {
  expect(keyInput({ ...plain, key: "Tab", shiftKey: true })).toEqual({
    type: "key",
    key: "Tab",
    shift: true,
  });
  expect(keyInput({ ...plain, key: "Escape" })).toBeNull();
  expect(keyInput({ ...plain, key: "a" })).toBeNull();
  expect(keyInput({ ...plain, key: "Enter", metaKey: true })).toBeNull();
});

test("a long paste is split without breaking a character", () => {
  const text = `${"a".repeat(TAKEOVER_TEXT_MAX - 1)}😀b`;
  const parts = textInputs(text).map((input) => (input.type === "text" ? input.text : ""));
  expect(parts).toHaveLength(2);
  expect(parts.join("")).toBe(text);
  expect(textInputs("")).toEqual([]);
});

test("quick presses on one spot count as a double and a triple click", () => {
  const press = { button: 0, x: 10, y: 10, at: 1000 };
  const first = nextPress(null, press);
  const second = nextPress(first, { ...press, x: 12, at: 1200 });
  const third = nextPress(second, { ...press, at: 1400 });
  expect([first, second, third].map((item) => item.clicks)).toEqual([1, 2, 3]);
  expect(nextPress(third, { ...press, at: 1500 }).clicks).toBe(1);
  expect(nextPress(first, { ...press, at: 1501 }).clicks).toBe(1);
  expect(nextPress(first, { ...press, x: 40, at: 1100 }).clicks).toBe(1);
  expect(nextPress(first, { ...press, button: 2, at: 1100 }).clicks).toBe(1);
});
