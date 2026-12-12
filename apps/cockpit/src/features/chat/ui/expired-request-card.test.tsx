import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { type Locale, translate, translatePlural } from "@/lib/i18n";
import { I18nContext, type I18nValue } from "@/lib/i18n-context";
import { ChatExpiredRequestCard } from "./expired-request-card";

function render(question: string | null, locale: Locale): string {
  const value = {
    locale,
    preference: locale,
    setPreference() {},
    t: (key, values) => translate(locale, key, values),
    tn: (key, count, values) => translatePlural(locale, key, count, values),
    dateTime: (date) => String(date),
  } as I18nValue;
  return renderToStaticMarkup(
    <I18nContext.Provider value={value}>
      <ChatExpiredRequestCard
        request={{ question }}
        busy={false}
        onAskAgain={() => {}}
        testId="expired"
      />
    </I18nContext.Provider>,
  );
}

test("an expired request names the question and offers to ask again in both languages", () => {
  const de = render("Which source?", "de");
  expect(de).toContain("Which source?");
  expect(de).toContain(translate("de", "chat.askAgain.action"));
  expect(de).toContain('data-testid="expired-ask"');
  const en = render(null, "en");
  expect(en).toContain("Expired request");
  expect(en).toContain("Ask again");
});

test("the ask-again prompt quotes the question with the language's quotation marks", () => {
  expect(translate("de", "chat.askAgain.prompt", { question: "Q" })).toEndWith(
    `: ${String.fromCharCode(0x201e)}Q${String.fromCharCode(0x201c)}`,
  );
  expect(translate("en", "chat.askAgain.prompt", { question: "Which source?" })).toBe(
    "Please ask me again: “Which source?”",
  );
});
