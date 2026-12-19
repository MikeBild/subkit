import { expect, test } from "bun:test";
import type { TakeoverInput } from "@shared/device/takeover.ts";
import { createTypedText } from "./typed-text.ts";

const text = (value: string): TakeoverInput => ({ type: "text", text: value });
const key = (name: "Enter" | "Tab" | "Backspace"): TakeoverInput => ({
  type: "key",
  key: name,
  shift: false,
});
const pointer = (action: "move" | "down"): TakeoverInput => ({
  type: "pointer",
  action,
  x: 0.5,
  y: 0.5,
  button: "left",
  clicks: 1,
});

test("every field the person filled is remembered, also over several pages", () => {
  const typed = createTypedText();
  for (const input of [text("me@exampl"), text("x"), key("Backspace"), text("e.org"), key("Enter")])
    typed.note(input);
  for (const input of [text("hunter"), pointer("move"), text("2"), pointer("down"), text("4711")])
    typed.note(input);
  expect(typed.texts()).toEqual(["me@example.org", "hunter2", "4711"]);
});

test("nothing typed is nothing remembered", () => {
  const typed = createTypedText();
  typed.note(key("Tab"));
  typed.note({ type: "reload" });
  expect(typed.texts()).toEqual([]);
});
