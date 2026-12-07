import { describe, expect, test } from "bun:test";
import { type TranslationKey, translate } from "@/lib/i18n";
import { composerHintFor } from "./composer-hint";

const de = (key: TranslationKey, params?: Record<string, string | number>) =>
  translate("de", key, params);
const base = { choiceOpen: false, formOpen: false, pendingText: null, sendPending: false };

describe("the hint above the composer", () => {
  test("an open choice card in the dock leaves the hint to screen readers", () => {
    expect(composerHintFor(de, { ...base, choiceOpen: true })).toEqual({
      text: de("chat.choice.hint"),
      visible: false,
    });
  });

  test("a form needs no hint, nothing open needs none either", () => {
    expect(composerHintFor(de, { ...base, formOpen: true })).toBeNull();
    expect(composerHintFor(de, base)).toBeNull();
  });

  test("a text question has no card, so the composer shows it until the answer is sent", () => {
    const pendingText = { question: "Welche Woche fasst der Wochenbericht zusammen?" };
    expect(composerHintFor(de, { ...base, pendingText })).toMatchObject({
      visible: true,
      question: true,
    });
    expect(composerHintFor(de, { ...base, pendingText, sendPending: true })).toBeNull();
  });
});
