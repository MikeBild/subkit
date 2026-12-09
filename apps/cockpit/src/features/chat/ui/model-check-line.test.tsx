import { describe, expect, test } from "bun:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { type Locale, translate, translatePlural } from "@/lib/i18n";
import { I18nContext, type I18nValue } from "@/lib/i18n-context";
import { ModelCheckLineView } from "./model-check-line";

function render(node: ReactNode, locale: Locale = "de"): string {
  const value = {
    locale,
    preference: locale,
    setPreference() {},
    t: (key, values) => translate(locale, key, values),
    tn: (key, count, values) => translatePlural(locale, key, count, values),
    dateTime: (date) => String(date),
  } as I18nValue;
  return renderToStaticMarkup(<I18nContext.Provider value={value}>{node}</I18nContext.Provider>);
}

const plain = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

describe("the chat shows the result of a background check", () => {
  const base = {
    connection_id: "11111111-1111-4111-8111-111111111111",
    model: "acme-70b",
    checked_at: null,
  };

  test("while it runs and when it failed, and nothing when it passed", () => {
    expect(plain(render(<ModelCheckLineView check={{ ...base, status: "pending" }} />))).toContain(
      base.model,
    );
    const failed = plain(
      render(
        <ModelCheckLineView
          check={{
            ...base,
            status: "failed",
            code: "ai_connection_key_rejected",
            reason: "Incorrect API key provided",
          }}
        />,
        "en",
      ),
    );
    expect(failed).toContain("acme-70b didn’t pass the check.");
    expect(failed).toContain("The provider rejected the API key.");
    expect(failed).toContain("Open AI settings");
    expect(render(<ModelCheckLineView check={{ ...base, status: "passed" }} />)).toBe("");
  });
});
