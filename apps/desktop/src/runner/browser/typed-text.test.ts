import { expect, test } from "bun:test";
import type { TakeoverInput, TakeoverKey } from "@shared/device/takeover.ts";
import type { FieldKind } from "./field-kind.ts";
import type { FieldValue } from "./private-values.ts";
import { createTypedText } from "./typed-text.ts";

const text = (value: string): TakeoverInput => ({ type: "text", text: value });
const key = (name: TakeoverKey, shift = false): TakeoverInput => ({
  type: "key",
  key: name,
  shift,
});
const pointer = (action: "move" | "down"): TakeoverInput => ({
  type: "pointer",
  action,
  x: 0.5,
  y: 0.5,
  button: "left",
  clicks: 1,
});
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
const plain = (value: string): FieldValue => ({ value, secret: false });
const secret = (value: string): FieldValue => ({ value, secret: true });
const typing = (...inputs: TakeoverInput[]) => {
  const typed = createTypedText(async () => null);
  for (const input of inputs) typed.note(input);
  return typed.values().map((entry) => entry.value);
};

test("text in a field of unknown kind counts as secret", () => {
  const typed = createTypedText(async () => null);
  for (const input of [text("me@exampl"), text("x"), key("Backspace"), text("e.org"), key("Enter")])
    typed.note(input);
  for (const input of [text("hunter"), pointer("move"), text("2"), pointer("down"), text("4711")])
    typed.note(input);
  expect(typed.values()).toEqual([secret("me@example.org"), secret("hunter2"), secret("4711")]);
});

test("an edited field is remembered as it stands, not as it was typed", () => {
  const left = Array.from({ length: 7 }, () => key("ArrowLeft"));
  expect(typing(text("me@exmple.org"), ...left, key("ArrowLeft"), text("a"))).toEqual([
    "me@example.org",
  ]);
  expect(typing(text("4829130"), key("End"), key("Backspace"))).toEqual(["482913"]);
  expect(typing(text("x48291"), key("Home"), key("Delete"))).toEqual(["48291"]);
  expect(typing(text("48a"), key("ArrowLeft", true), text("2"), key("ArrowRight"))).toEqual([
    "482",
  ]);
  expect(typing(text("ab"), key("Home"), key("Backspace"), key("End"), key("Delete"))).toEqual([
    "ab",
  ]);
});

test("a submitted password of plain letters stays a password, a search stays a word", async () => {
  let kind: FieldKind = "plain";
  const typed = createTypedText(async () => kind);
  typed.note(text("Ber"));
  await settle();
  typed.note(text("lin"));
  typed.note(key("Enter"));
  kind = "secret";
  typed.note(text("correcthorse"));
  await settle();
  typed.note(key("Enter"));
  expect(typed.values()).toEqual([plain("Berlin"), secret("correcthorse")]);
});

test("an answer that belongs to the field before is not used for the next one", async () => {
  const answers: ((kind: FieldKind) => void)[] = [];
  const typed = createTypedText(() => new Promise((resolve) => void answers.push(resolve)));
  typed.note(text("first"));
  typed.note(key("Tab"));
  typed.note(text("second"));
  answers[0]?.("plain");
  await settle();
  expect(answers).toHaveLength(2);
  answers[1]?.("plain");
  await settle();
  expect(typed.values()).toEqual([secret("first"), plain("second")]);
});

test("a failing question is no reason to forget, and the newest texts are kept", async () => {
  const typed = createTypedText(() => Promise.reject(new Error("gone")));
  for (let i = 0; i < 205; i += 1) {
    typed.note(text(`text-${i}`));
    typed.note(key("Tab"));
  }
  await settle();
  const values = typed.values();
  expect(values).toHaveLength(200);
  expect(values.at(-1)).toEqual(secret("text-204"));
});

test("nothing typed is nothing remembered", () => {
  expect(typing(key("Tab"), key("Backspace"), { type: "reload" })).toEqual([]);
});
