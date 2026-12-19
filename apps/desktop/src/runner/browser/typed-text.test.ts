import { expect, test } from "bun:test";
import type { TakeoverInput, TakeoverKey } from "@shared/device/takeover.ts";
import type { FocusedField } from "./field-kind.ts";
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
  const back = [key("ArrowLeft", true), key("ArrowLeft", true)];
  expect(typing(text("abc-123"), ...back, key("ArrowLeft"), text("X"))).toEqual(["abc-1X23"]);
  expect(typing(text("abc-123"), ...back, key("ArrowRight"), text("X"))).toEqual(["abc-123X"]);
  expect(typing(text("ab"), key("Home"), key("Backspace"), key("End"), key("Delete"))).toEqual([
    "ab",
  ]);
});

function page(first: FocusedField | null) {
  const focus = { field: first };
  const typed = createTypedText(async () => focus.field);
  return {
    typed,
    async type(value: string, field: FocusedField | null = focus.field) {
      focus.field = field;
      typed.note(text(value));
      await settle();
    },
  };
}
const field = (place: string, length: number, secret = false): FocusedField => ({
  place,
  length,
  secret,
});

test("a submitted password of plain letters stays a password, a search stays a word", async () => {
  const { typed, type } = page(null);
  await type("Berli", field("1", 5));
  typed.note(text("n"));
  typed.note(key("Enter"));
  await type("correcthorse", field("2", 12, true));
  typed.note(key("Enter"));
  expect(typed.values()).toEqual([plain("Berlin"), secret("correcthorse")]);
});

test("a page that moves the focus by itself starts a new text", async () => {
  const { typed, type } = page(null);
  await type("annaber", field("1", 7));
  await type("g", field("2", 0, true));
  await type("correcthorse", field("2", 12, true));
  expect(typed.values()).toEqual(
    expect.arrayContaining([plain("annaberg"), secret("correcthorse")]),
  );
});

test("a page that empties the field by itself starts a new text", async () => {
  const { typed, type } = page(null);
  await type("111111", field("1", 6));
  await type("482913", field("1", 6));
  expect(typed.values().map((entry) => entry.value)).toEqual(
    expect.arrayContaining(["111111", "482913"]),
  );
});

test("a code typed into boxes of one digit is remembered as a whole too", async () => {
  const { typed, type } = page(null);
  for (const [index, digit] of [..."482913"].entries())
    await type(digit, field(String(Math.min(index + 2, 6)), index === 5 ? 1 : 0, true));
  expect(typed.values()).toContainEqual(secret("482913"));
});

test("a second try in boxes the page emptied is remembered as its own code", async () => {
  const { typed, type } = page(null);
  for (const code of ["111111", "482913"])
    for (const [index, digit] of [...code].entries())
      await type(digit, field(String((index + 1) % 6), 0, true));
  expect(typed.values()).toContainEqual(secret("482913"));
});

test("a field that is emptied after every digit still gives the whole code", async () => {
  const { typed, type } = page(null);
  for (const digit of "482913") await type(digit, field("1", 0));
  expect(typed.values()).toContainEqual(plain("482913"));
});

test("a code the field stores without its separators is remembered both ways", async () => {
  const { typed, type } = page(null);
  await type("ABCD-12", field("1", 6));
  await type("34", field("1", 8));
  expect(typed.values().map((entry) => entry.value)).toEqual(
    expect.arrayContaining(["ABCD-1234", "ABCD1234"]),
  );
});

test("words typed before a page moved the focus stay words", async () => {
  const { typed, type } = page(null);
  await type("Berlin", field("1", 6));
  await type("Mitte", field("2", 5));
  expect(typed.values()).toEqual(expect.arrayContaining([plain("Berlin"), plain("Mitte")]));
});

test("a field that takes fewer characters is remembered as it stands", async () => {
  const { typed, type } = page(null);
  await type("4829130", field("1", 6));
  expect(typed.values().map((entry) => entry.value)).toContain("482913");
});

test("text pasted right before Enter counts as secret", () => {
  const typed = createTypedText(async () => field("1", 0));
  typed.note(text("correcthorse"));
  typed.note(key("Enter"));
  expect(typed.values()).toEqual([secret("correcthorse")]);
});

test("an answer about the field before is not used for the next one", async () => {
  const answers: ((value: FocusedField) => void)[] = [];
  const typed = createTypedText(() => new Promise((resolve) => void answers.push(resolve)));
  typed.note(text("first"));
  typed.note(key("Tab"));
  typed.note(text("second"));
  answers[0]?.(field("1", 5));
  await settle();
  answers[1]?.(field("2", 6));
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
