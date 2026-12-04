import type { Translate } from "@/lib/i18n";
import { clipAtWord, conversationExcerpt } from "@/lib/presentation";

const EXCERPT_CHARS = 60;

/**
 * The short request that turns an answer into a skill. The answer itself stays out of the
 * bubble: the model reads it from the conversation. The latest answer is "the answer above";
 * an older one is named by its first words so the model finds the right one.
 */
export function skillFromAnswerPrompt(t: Translate, answer: { text: string; latest: boolean }) {
  if (answer.latest) return t("kn.skills.fromAnswerPrompt");
  const excerpt = clipAtWord(
    conversationExcerpt(answer.text, "", t("tool.referenceHiddenInline")),
    EXCERPT_CHARS,
  );
  return excerpt ? t("kn.skills.fromAnswerQuoted", { excerpt }) : t("kn.skills.fromAnswerPrompt");
}
