import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setupDe, setupEn } from "../../apps/cockpit/src/lib/i18n/setup.ts";
import {
  workflowReviewDe,
  workflowReviewEn,
} from "../../apps/cockpit/src/lib/i18n/workflow-review.ts";
import { commitGateBypassed } from "../../apps/engine/src/conversations/persistence/commit-workflow.ts";

const guideDir = join(import.meta.dir, "../../apps/engine/src/http/reference");

const sectionContaining = (locale: string, marker: string) => {
  const guide = readFileSync(join(guideDir, `first-workflow.${locale}.md`), "utf8");
  return guide.split(/\n(?=### )/).find((section) => section.includes(marker)) ?? "";
};

const locales = [
  { locale: "en", review: workflowReviewEn, setup: setupEn },
  { locale: "de", review: workflowReviewDe, setup: setupDe },
];

const bold = (text: string) => `**${text}**`;

describe("first workflow confirm section matches the final-run card and ask_before_writing", () => {
  test("an inactive draft saves without approval unless ask_before_writing is on", () => {
    expect(commitGateBypassed({ ask_before_writing: false })).toBe(true);
    expect(commitGateBypassed({})).toBe(true);
    expect(commitGateBypassed({ ask_before_writing: true })).toBe(false);
  });

  for (const { locale, review, setup } of locales) {
    const runNow = bold(review["finalRun.runNow"]);
    const askFirst = bold(setup["rules.askFirst.label"]);
    const askFirstRule = setup["rules.askFirst.hint"].split(/(?<=\.)\s+/)[0] ?? "";
    const section = sectionContaining(locale, runNow);
    const paragraphs = section.split(/\n\s*\n/);

    test(`${locale}: the confirm section names the final-run card as the UI labels it`, () => {
      expect(section).not.toBe("");
      for (const key of [
        "finalRun.environment",
        "finalRun.effects",
        "finalRun.runNow",
        "finalRun.saveOnly",
        "finalRun.notNow",
        "finalRun.turnOnProd",
        "finalRun.turnOnDev",
      ] as const) {
        expect(section).toContain(bold(review[key]));
      }
      expect(section).toContain(review["finalRun.firstRun"]);
      expect(section).toContain(review["finalRun.pair"]);
    });

    test(`${locale}: the final-run card does not depend on ${askFirst}`, () => {
      const cardLines = section.split("\n").filter((line) => line.includes(runNow));
      expect(cardLines.length).toBeGreaterThan(0);
      for (const line of cardLines) expect(line).not.toContain(askFirst);
    });

    test(`${locale}: ${askFirst} only adds asks before unconfirmed writes and links to setup.md`, () => {
      expect(askFirstRule.length).toBeGreaterThan(0);
      const askFirstParagraphs = paragraphs.filter((paragraph) => paragraph.includes(askFirst));
      expect(askFirstParagraphs.length).toBeGreaterThan(0);
      for (const paragraph of askFirstParagraphs) {
        expect(paragraph).toContain(askFirstRule);
        expect(paragraph).toContain("(setup.md#");
      }
    });
  }
});
