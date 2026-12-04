import { expect, test } from "bun:test";
import { CATALOGS, type TranslationKey, translate } from "@/lib/i18n";
import type { AttentionItem } from "./attention-projection";
import { attentionRow } from "./overview-model";
import { item } from "./overview-model-fixtures.ts";

const SHORT_PREFIX = "overview.short.";

const reasons = [
  ...new Set(
    Object.keys(CATALOGS.en)
      .filter((key) => key.startsWith(SHORT_PREFIX))
      .map((key) => key.slice(SHORT_PREFIX.length).replace(/\.(one|other)$/, "")),
  ),
];

const meaningfulWords = (text: string) =>
  new Set(
    text
      .toLowerCase()
      .split(/[^\p{L}]+/u)
      .filter((word) => word.length > 3),
  );

test("a row under Needs you says its state once: the line under the name adds what the badge does not say", () => {
  const repeats: string[] = [];
  for (const locale of ["de", "en"] as const) {
    const t = (key: TranslationKey, values?: Record<string, string | number>) =>
      translate(locale, key, values);
    for (const reason of reasons) {
      const row = attentionRow(item({ reason: reason as AttentionItem["reason"] }), t);
      const badgeText = t(row.badge.label).toLowerCase();
      const badge = meaningfulWords(badgeText);
      const line = meaningfulWords(row.reason);
      const adds = [...line].some((word) => !badge.has(word));
      if (row.reason.toLowerCase().includes(badgeText) || !adds)
        repeats.push(`${locale} ${reason}`);
    }
  }
  expect(repeats).toEqual([]);
});

test("a question waiting for the person carries the shared status word", () => {
  for (const locale of ["de", "en"] as const) {
    const t = (key: TranslationKey) => translate(locale, key);
    const row = attentionRow(item({ reason: "awaiting_answer" }), t);
    expect(t(row.badge.label)).toBe(t("status.awaitingInput"));
  }
});
