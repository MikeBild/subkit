import { describe, expect, test } from "bun:test";
import { routerPath, taskHref } from "@/app/links";
import { type TranslationKey, translate } from "@/lib/i18n";
import type { AttentionItem } from "./attention-projection";
import { actionLabelKey, attentionRow, attentionSentence, sentenceText } from "./overview-model";
import { de, item, NOW, W } from "./overview-model-fixtures.ts";

const en = (key: TranslationKey, values?: Record<string, string | number>) =>
  translate("en", key, values);

const missedTask = (overrides: Partial<AttentionItem> = {}): AttentionItem =>
  item({
    id: `task:${W}`,
    class: "failing",
    severity: "notice",
    kind: "task",
    subject: { kind: "task", id: W, name: "Invoice follow-up" },
    reason: "schedule_runs_missed",
    trigger: { kind: "schedule", name: null },
    since: null,
    counts: { missed_runs: 3 },
    detail: "ai_access_missing, previous_run_active",
    actions: [
      { verb: "open", href: `/cockpit/tasks/${W}`, primary: true, permission: "task:read" },
    ],
    ...overrides,
  });

function expectedSentence(
  t: typeof en,
  subjectKey: TranslationKey,
  name: string,
  count: number,
  reasons: readonly string[],
): string {
  const subject = t(subjectKey, { name: t("overview.quoted", { name }) });
  const lead =
    count > 1
      ? t("overview.reason.schedule_runs_missedCount", { subject, count })
      : t("overview.reason.schedule_runs_missed", { subject });
  const why = reasons
    .map((reason) => t(`scheduleHistory.reason.${reason}` as TranslationKey))
    .join(" ")
    .replace(/\.$/, "");
  return why ? `${lead}. ${why}.` : `${lead}.`;
}

describe("missed planned runs of an agent task", () => {
  test("one sentence with the count and every reason, in both languages", () => {
    const entry = missedTask();
    const reasons = ["ai_access_missing", "previous_run_active"];
    expect(sentenceText(attentionSentence(entry, en, NOW))).toBe(
      expectedSentence(en, "overview.subject.task", "Invoice follow-up", 3, reasons),
    );
    expect(sentenceText(attentionSentence(entry, de, NOW))).toBe(
      expectedSentence(de, "overview.subject.task", "Invoice follow-up", 3, reasons),
    );
    expect(sentenceText(attentionSentence(entry, en, NOW))).toBe(
      "The task “Invoice follow-up” missed 3 planned runs. On hold: no AI provider is set up. Set one up and the schedule runs again. Skipped: the previous run was still going.",
    );
  });

  test("a single missed run without a known reason is one short sentence", () => {
    const entry = missedTask({ counts: { missed_runs: 1 }, detail: null });
    expect(sentenceText(attentionSentence(entry, en, NOW))).toBe(
      "The task “Invoice follow-up” missed a planned run.",
    );
    expect(sentenceText(attentionSentence(entry, de, NOW))).toBe(
      expectedSentence(de, "overview.subject.task", "Invoice follow-up", 1, []),
    );
  });

  test("the row reads like the workflow item and leads to the task", () => {
    const entry = missedTask();
    const [primary] = entry.actions;
    if (!primary) throw new Error("fixture without an action");
    expect(en(actionLabelKey(primary, entry))).toBe(en("overview.action.openTask"));
    expect(routerPath(primary.href)).toBe(taskHref(W));
    const row = attentionRow(entry, de);
    expect(row).toMatchObject({
      name: "Invoice follow-up",
      reason: de("overview.short.schedule_runs_missed"),
      machine: null,
    });
    expect(row.badge.label).toBe("overview.state.missed");
  });

  test("every task hold reason has its own sentence in both languages", () => {
    for (const reason of [
      "grant_exhausted",
      "grant_fingerprint_mismatch",
      "owner_unavailable",
      "ai_access_missing",
    ]) {
      const key = `scheduleHistory.reason.${reason}` as TranslationKey;
      expect(en(key)).not.toBe(key);
      expect(de(key)).not.toBe(en(key));
    }
  });
});

describe("missed planned runs of a workflow", () => {
  test("name the workflow first and end with one full stop", () => {
    const missed = item({
      reason: "schedule_runs_missed",
      since: null,
      counts: { missed_runs: 3 },
      detail: "failure_backoff, input_required",
    });
    const reasons = ["failure_backoff", "input_required"];
    expect(sentenceText(attentionSentence(missed, en, NOW))).toBe(
      expectedSentence(en, "overview.subject.workflow", "Monatsbericht", 3, reasons),
    );
    expect(sentenceText(attentionSentence(missed, de, NOW))).toBe(
      expectedSentence(de, "overview.subject.workflow", "Monatsbericht", 3, reasons),
    );
    expect(sentenceText(attentionSentence(missed, en, NOW))).toMatch(
      /^The workflow “Monatsbericht” missed 3 planned runs\. .*[^.]\.$/,
    );
  });
});
