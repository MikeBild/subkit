import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { type Locale, translate, translatePlural } from "@/lib/i18n";
import { I18nContext, type I18nValue } from "@/lib/i18n-context";
import { RunApprovalCardView, waitsForRunApproval } from "./run-approval-card";

function render(name: string | null, locale: Locale = "de"): string {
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
      <RunApprovalCardView name={name} href="/cockpit/tasks/t1" testId="card" />
    </I18nContext.Provider>,
  );
}

describe("the run is waiting for your go-ahead", () => {
  test("names the task and links to its page in both languages", () => {
    const de = render("Rechnungen nachfassen");
    expect(de).toContain(translate("de", "chat.runApproval.title"));
    expect(de).toContain("Aufgabe: Rechnungen nachfassen");
    expect(de).toContain('href="/cockpit/tasks/t1"');
    expect(de).toContain(translate("de", "chat.runApproval.open"));
    const en = render("Chase invoices", "en");
    expect(en).toContain("The run is waiting for your go-ahead");
    expect(en).toContain("Open decision");
  });

  test("without a name the card still offers the page", () => {
    expect(render(null)).not.toContain("Aufgabe:");
  });

  test("shows only while the run waits for an approval", () => {
    expect(waitsForRunApproval({ state: "waiting", waiting_reason: "approval" })).toBe(true);
    expect(waitsForRunApproval({ state: "waiting", waiting_reason: "question" })).toBe(false);
    expect(waitsForRunApproval({ state: "running", waiting_reason: null })).toBe(false);
    expect(waitsForRunApproval(undefined)).toBe(false);
  });
});
