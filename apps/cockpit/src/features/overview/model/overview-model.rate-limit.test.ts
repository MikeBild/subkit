import { describe, expect, test } from "bun:test";
import { type TranslationKey, translate } from "@/lib/i18n";
import { attentionSentence } from "./overview-model";
import { de, item } from "./overview-model-fixtures.ts";

const en = (key: TranslationKey, values?: Record<string, string | number>) =>
  translate("en", key, values);

const NOW = Date.parse("2026-12-08T09:00:00.000Z");

const paused = item({
  id: "connector:c1",
  class: "failing",
  severity: "urgent",
  kind: "connector",
  subject: { kind: "connector", id: "c1", name: "GitHub" },
  reason: "degraded",
  cause_class: "rate_limited",
  since: "2026-12-08T08:55:00.000Z",
});

describe("a connector paused by the provider's rate limit", () => {
  test("the inbox names the rate limit as the cause in both languages", () => {
    const plain = { ...paused, cause_class: null };
    for (const t of [en, de]) {
      expect(attentionSentence(paused, t, NOW).lead).toBe(
        t("overview.withCause", {
          sentence: attentionSentence(plain, t, NOW).lead,
          cause: t("cause.rate_limited"),
        }),
      );
    }
    expect(attentionSentence(paused, en, NOW).lead).toEndWith(": Provider rate limit reached");
    expect(attentionSentence(paused, de, NOW).lead).toEndWith(
      ": Abrufgrenze des Anbieters erreicht",
    );
  });

  test("a connector limited for another reason keeps the plain sentence", () => {
    const plain = { ...paused, cause_class: null };
    expect(attentionSentence(plain, en, NOW).lead).not.toContain("rate limit");
    expect(attentionSentence(plain, de, NOW).lead).not.toContain("Abrufgrenze");
  });
});
