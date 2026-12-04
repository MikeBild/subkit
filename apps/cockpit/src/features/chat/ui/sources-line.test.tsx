import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { type Locale, translate, translatePlural } from "@/lib/i18n";
import { I18nContext, type I18nValue } from "@/lib/i18n-context";
import { SourcesLine } from "./sources-line";

function render(locale: Locale, defaultOpen = false): string {
  const value: I18nValue = {
    locale,
    preference: locale,
    setPreference() {},
    t: (key, values) => translate(locale, key, values),
    tn: (key, count, values) => translatePlural(locale, key, count, values),
    dateTime: (date) => String(date),
  };
  return renderToStaticMarkup(
    <I18nContext.Provider value={value}>
      <SourcesLine
        testId="s"
        defaultOpen={defaultOpen}
        sources={{
          shown: [
            { key: "a", kind: "docs", label: "https://api-dashboard.example.com/x", path: null },
            { key: "b", kind: "knowledge", label: "Runbook", path: null },
          ],
          more: 1,
        }}
      />
    </I18nContext.Provider>,
  );
}

test("the sources fold into one toggle that counts them", () => {
  const de = render("de");
  expect(de).toContain("Quellen (3)");
  expect(de).toContain('aria-expanded="false"');
  expect(de).toMatch(/<ul[^>]*hidden=""/);
  expect(render("en")).toContain("Sources (3)");
});

test("inside, a web address reads as its host name", () => {
  const open = render("de", true);
  expect(open).toContain(">api-dashboard.example.com</a>");
  expect(open).not.toContain(">https://");
  expect(open).toContain("Runbook");
  expect(open).toContain(translate("de", "chat.sources.more", { count: 1 }));
});
