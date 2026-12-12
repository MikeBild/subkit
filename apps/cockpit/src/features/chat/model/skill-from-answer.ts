import type { Translate } from "@/lib/i18n";
import { clipAtWord, conversationExcerpt } from "@/lib/presentation";

const EXCERPT_CHARS = 60;

export function skillFromAnswerPrompt(t: Translate, answer: { text: string; latest: boolean }) {
  if (answer.latest) return t("kn.skills.fromAnswerPrompt");
  const excerpt = clipAtWord(
    conversationExcerpt(answer.text, "", t("tool.referenceHiddenInline")),
    EXCERPT_CHARS,
  );
  return excerpt ? t("kn.skills.fromAnswerQuoted", { excerpt }) : t("kn.skills.fromAnswerPrompt");
}
