import type { Translate } from "@/lib/i18n";
import { questionExcerpt } from "./text";

export interface ComposerHint {
  text: string;
  visible: boolean;
  question?: boolean;
}

/**
 * The line above the composer. A question card in the dock already shows what is asked, so
 * the hint for an open choice stays for screen readers only; a form needs no hint. A text
 * question has no card, so the composer shows it.
 */
export function composerHintFor(
  t: Translate,
  input: {
    choiceOpen: boolean;
    formOpen: boolean;
    pendingText: { question: string } | null;
    sendPending: boolean;
  },
): ComposerHint | null {
  if (input.choiceOpen) return { text: t("chat.choice.hint"), visible: false };
  if (input.formOpen) return null;
  if (input.pendingText && !input.sendPending)
    return {
      text: t("chat.text.question", { question: questionExcerpt(input.pendingText.question) }),
      visible: true,
      question: true,
    };
  return null;
}
