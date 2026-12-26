import { describe, expect, test } from "bun:test";
import { type TranslationKey, translate } from "@/lib/i18n";
import { attentionRow, attentionSentence } from "./overview-model";
import { de, item } from "./overview-model-fixtures.ts";

const en = (key: TranslationKey, values?: Record<string, string | number>) =>
  translate("en", key, values);

const BEFORE = Date.parse("2026-12-25T09:00:00.000Z");
const AFTER = Date.parse("2027-01-14T00:00:00.000Z");

const retiring = item({
  id: "model-retiring:openai:gpt-4.1-mini",
  class: "decide",
  severity: "notice",
  kind: "model",
  subject: { kind: "settings", id: "t1", name: "GPT-4.1 mini" },
  reason: "model_retiring",
  deadline: "2027-01-14T00:00:00.000Z",
  detail: "GPT-6 Luna",
});

const timezone = item({
  id: "schedule-timezone:s1",
  class: "stopped",
  severity: "urgent",
  kind: "workflow",
  subject: { kind: "workflow", id: "w1", name: "Daily digest" },
  reason: "schedule_timezone_invalid",
  detail: "Europe/Berln",
});

describe("a model the provider shuts down", () => {
  test("names the model, the date and the successor in both languages", () => {
    for (const t of [en, de]) {
      const { lead } = attentionSentence(retiring, t, BEFORE);
      for (const part of ["GPT-4.1 mini", "2027-01-14", "GPT-6 Luna"]) expect(lead).toContain(part);
      expect(attentionSentence(retiring, t, AFTER).lead).not.toBe(lead);
      expect(attentionRow(retiring, t).reason).toContain("2027-01-14");
    }
  });
});

describe("a schedule in an unknown time zone", () => {
  test("names the workflow and the zone in both languages", () => {
    for (const t of [en, de]) {
      const { lead } = attentionSentence(timezone, t, BEFORE);
      expect(lead).toContain("Daily digest");
      expect(lead).toContain("Europe/Berln");
      expect(attentionRow(timezone, t).reason).toContain("Europe/Berln");
    }
  });
});
