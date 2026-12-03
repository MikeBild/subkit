export type AnswerReviewLocale = "de" | "en";

export const ANSWER_REVIEW_COPY = {
  sources: {
    de: "Ich bin mir nicht sicher, ob meine Antwort durch die angegebenen Quellen gedeckt ist. Stimmt sie so, oder was soll ich korrigieren?",
    en: "I am not sure my answer is backed by the sources I cited. Is it correct, or what should I fix?",
  },
  result: {
    de: "Ich bin mir bei diesem Ergebnis nicht sicher. Passt es so, oder was soll ich ändern?",
    en: "I am not sure about this result. Does it look right, or what should I change?",
  },
  placeholder: {
    de: "„Passt so“ oder beschreibe die Korrektur",
    en: "“Looks right” or describe the fix",
  },
} as const;
