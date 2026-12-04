import { expect, test } from "bun:test";
import { translate } from "@/lib/i18n";
import { skillFromAnswerPrompt } from "./skill-from-answer";

const de = (key: Parameters<typeof translate>[1], values?: Record<string, string | number>) =>
  translate("de", key, values);
const en = (key: Parameters<typeof translate>[1], values?: Record<string, string | number>) =>
  translate("en", key, values);

const ANSWER =
  "## Prüfung des Entwurfs\n\nDamit ist mit Unterhaltung 926d87ab-74cb-4473-acb1-c3b4d28ff42b ein Run verknüpft, und so weiter.";

test("the latest answer is asked for in one short sentence, not pasted", () => {
  expect(skillFromAnswerPrompt(de, { text: ANSWER, latest: true })).toBe(
    "Erstelle aus der Antwort oben eine Anleitung.",
  );
  expect(skillFromAnswerPrompt(en, { text: ANSWER, latest: true })).toBe(
    "Turn the answer above into a team practice.",
  );
});

test("an older answer is named by its first words, without identifiers or markup", () => {
  const prompt = skillFromAnswerPrompt(de, { text: ANSWER, latest: false });
  expect(prompt.startsWith("Erstelle aus deiner Antwort „Prüfung des Entwurfs")).toBe(true);
  expect(prompt.endsWith("“ eine Anleitung.")).toBe(true);
  expect(prompt).not.toContain("926d87ab");
  expect(prompt).not.toContain("##");
  expect(prompt.length).toBeLessThan(110);
});
