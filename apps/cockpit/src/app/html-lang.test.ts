import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { createLocaleStore, LOCALE_STORAGE_KEY, resolveLocale } from "@/lib/locale-store";

const shell = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
const inline = shell.match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? "";

function firstPaintLang(stored: string | null, languages: string[]): string {
  const dom = new JSDOM("<!doctype html><html lang='en'><head></head><body></body></html>", {
    url: "http://localhost/cockpit/",
    runScripts: "outside-only",
  });
  if (stored) dom.window.localStorage.setItem(LOCALE_STORAGE_KEY, stored);
  Object.defineProperty(dom.window.navigator, "languages", { value: languages });
  dom.window.matchMedia = (() => ({ matches: false })) as unknown as typeof dom.window.matchMedia;
  dom.window.eval(inline);
  return dom.window.document.documentElement.lang;
}

describe("the html lang follows the UI language", () => {
  test("before the first paint, from the stored choice or the browser languages", () => {
    expect(inline).toContain("sk-cockpit-locale");
    expect(firstPaintLang("de", ["en-US"])).toBe("de");
    expect(firstPaintLang("en", ["de-DE"])).toBe("en");
    for (const languages of [["de-DE", "en"], ["fr-FR", "de"], ["fr-FR"], []]) {
      expect(firstPaintLang(null, languages)).toBe(resolveLocale(languages));
    }
  });

  test("and stays in sync when the language switches", () => {
    const storage = new Map<string, string>();
    const applied: string[] = [];
    const store = createLocaleStore({
      read: (key) => storage.get(key) ?? null,
      write: (key, value) => void storage.set(key, value),
      remove: (key) => void storage.delete(key),
      languages: () => ["en-US"],
      apply: (locale) => applied.push(locale),
      share: () => {},
    });
    store.set("de");
    store.set("en");
    store.set("auto");
    expect(applied).toEqual(["en", "de", "en", "en"]);
  });
});
