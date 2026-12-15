import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { type Locale, translate, translatePlural } from "@/lib/i18n";
import { I18nContext, type I18nValue } from "@/lib/i18n-context";
import type { DecisionFailure } from "../model/decision-failure";
import { DecisionFailureNotice } from "./decision-failure-notice";

function render(failure: DecisionFailure, locale: Locale = "de"): string {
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
      <DecisionFailureNotice
        failure={failure}
        testId="choice-error"
        location={{ pathname: "/cockpit/chat/c1", search: "" }}
      />
    </I18nContext.Provider>,
  );
}

describe("DecisionFailureNotice", () => {
  test("asks to sign in again and links back to this chat when the session has ended", () => {
    const html = render("sign_in");
    expect(html).toContain(translate("de", "chat.decision.signInTitle"));
    expect(html).toContain(translate("de", "chat.decision.signIn"));
    expect(html).toContain('data-testid="choice-error-sign-in"');
    expect(html).toContain("/v1/identity/cockpit-login?return_to=%2Fcockpit%2Fchat%2Fc1");
    expect(html).not.toContain(translate("de", "chat.decision.failed"));
  });

  test("keeps the plain retry notice for every other failure", () => {
    const html = render("retry", "en");
    expect(html).toContain(translate("en", "chat.decision.failed"));
    expect(html).toContain(translate("en", "chat.decision.failedBody"));
    expect(html).not.toContain("cockpit-login");
  });
});
