import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { type Locale, translate, translatePlural } from "@/lib/i18n";
import { I18nContext, type I18nValue } from "@/lib/i18n-context";
import { EngineWording } from "@/lib/machine-label";

function render(locale: Locale): string {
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
      <EngineWording text="Monthly token budget for the tenant" />
    </I18nContext.Provider>,
  );
}

describe("the engine's wording", () => {
  test("the raw words stay folded under the technical details, marked as English", () => {
    const html = render("de");
    expect(html).toContain("<details");
    expect(html).not.toContain("<details open");
    expect(html).toContain("<summary");
    expect(html).toContain(">Technische Angaben</summary>");
    expect(html).toMatch(/<span lang="en"[^>]*>Monthly token budget for the tenant<\/span>/);
  });

  test("on an English screen the fold says “Technical details”", () => {
    const html = render("en");
    expect(html).toContain(`>${translate("en", "common.engineWordingLabel")}</summary>`);
    expect(html).toMatch(/<span lang="en"[^>]*>Monthly token budget for the tenant<\/span>/);
  });

  test("the settings page does not render the engine's description at all", () => {
    const source = readFileSync(resolve(import.meta.dir, "../pages/settings.tsx"), "utf8");
    expect(source).not.toContain("meta.description");
  });
});
