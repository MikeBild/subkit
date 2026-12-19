import { expect, test } from "bun:test";
import type { TakeoverInput, TakeoverKey } from "@shared/device/takeover.ts";
import type { FieldValue } from "./private-values.ts";
import { createTypedText } from "./typed-text.ts";

const text = (value: string): TakeoverInput => ({ type: "text", text: value });
const key = (name: TakeoverKey): TakeoverInput => ({ type: "key", key: name, shift: false });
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

function typing() {
  const page: { fields: FieldValue[] | null } = { fields: [] };
  const typed = createTypedText(async () => page.fields);
  return {
    typed,
    async enter(input: TakeoverInput, fields: FieldValue[] | null) {
      page.fields = fields;
      typed.note(input);
      await settle();
    },
  };
}

test("without a look at the fields everything typed counts as secret", () => {
  const typed = createTypedText(async () => null);
  for (const input of [text("me@exampl"), text("x"), key("Backspace"), text("e.org"), key("Enter")])
    typed.note(input);
  for (const input of [text("hunter"), pointer("move"), text("2"), pointer("down"), text("4711")])
    typed.note(input);
  expect(typed.values()).toEqual([secret("me@example.org"), secret("hunter2"), secret("4711")]);
});

test("an edited field is remembered as it stands, not as it was typed", async () => {
  const { typed, enter } = typing();
  await enter(text("me@exmple.org"), [plain("me@exmple.org")]);
  await enter(key("ArrowLeft"), null);
  await enter(text("a"), [plain("me@example.org")]);
  await enter(pointer("down"), null);
  await enter(key("Delete"), [plain("48291")]);
  expect(typed.values()).toEqual(expect.arrayContaining([plain("me@example.org"), plain("48291")]));
});

test("a submitted password of plain letters stays a password, a search stays a word", async () => {
  const { typed, enter } = typing();
  await enter(text("Berlin"), [plain("Berlin")]);
  await enter(key("Enter"), []);
  await enter(text("correcthorse"), [secret("correcthorse")]);
  await enter(key("Enter"), []);
  expect(typed.values()).toEqual([plain("Berlin"), secret("correcthorse")]);
});

test("a slow look that ends after the next field still counts", async () => {
  let answer: (values: FieldValue[]) => void = () => {};
  const typed = createTypedText(
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  );
  typed.note(text("Berlin"));
  typed.note(key("Tab"));
  answer([plain("Berlin")]);
  await settle();
  expect(typed.values()).toEqual([plain("Berlin")]);
});

test("a look that fails is no reason to forget, and the newest texts are kept", async () => {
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
  const typed = createTypedText(async () => [plain("prefilled")]);
  typed.note(key("Tab"));
  typed.note({ type: "reload" });
  expect(typed.values()).toEqual([]);
});
