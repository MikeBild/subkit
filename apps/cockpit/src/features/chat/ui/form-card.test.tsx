import { expect, test } from "bun:test";
import { FIELD_WORDS } from "@shared/i18n/field-titles.ts";
import { renderToStaticMarkup } from "react-dom/server";
import { type Locale, translate, translatePlural } from "@/lib/i18n";
import { I18nContext, type I18nValue } from "@/lib/i18n-context";
import type { ChatForm } from "../model/form";
import { ChatFormCard } from "./form-card";

function render(form: ChatForm, locale: Locale = "de"): string {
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
      <ChatFormCard form={form} busy={false} error={false} onAnswer={() => {}} testId="form" />
    </I18nContext.Provider>,
  );
}

const credential: ChatForm = {
  id: "credential",
  toolCallId: "ask",
  question: "Enter the Metabase API key",
  expiresAt: "2030-01-01T00:00:00Z",
  intentKind: "save_connector_draft",
  fields: [
    { name: "token", label: "API key", type: "password", sensitive: true, required: true },
    { name: "host", label: "Host", type: "text" },
  ],
};

function input(html: string, testId: string): string {
  return html.match(new RegExp(`<input[^>]*data-testid="${testId}"[^>]*>`))?.[0] ?? "";
}

test("a password field renders as a masked input with a truthful hint", () => {
  const html = render(credential);
  const secret = input(html, "form-field-0");
  expect(secret).toContain('type="password"');
  expect(secret).toContain('autoComplete="new-password"');
  expect(secret).toContain('value=""');
  expect(html).toContain("Wird verschlüsselt gespeichert und nie wieder angezeigt.");
  expect(input(html, "form-field-1")).toContain('type="text"');
  expect(html).not.toContain('data-testid="form-field-1-hint"');
});

test("without a connector save the hint claims no storage at all", () => {
  const html = render({ ...credential, intentKind: undefined }, "en");
  expect(html).toContain("Never stored or shown in the chat.");
  expect(html).not.toContain("encrypted");
});

test("a sensitive text field is masked too and never shows a default", () => {
  const html = render({
    ...credential,
    fields: [
      { name: "api_key", label: "Key", type: "text", sensitive: true, default: "leaked-default" },
    ],
  });
  expect(input(html, "form-field-0")).toContain('type="password"');
  expect(html).not.toContain("leaked-default");
});

test("field labels never show a raw key or monospace, in German and English", () => {
  const keyed: ChatForm = {
    ...credential,
    intentKind: undefined,
    fields: [
      { name: "recipient_email", label: "recipient_email", type: "text", required: true },
      { name: "report_date", label: "report_date", type: "text" },
      { name: "sender_name", label: "senderName", type: "text" },
    ],
  };
  for (const locale of ["de", "en"] as const) {
    const html = render(keyed, locale);
    const labels = [...html.matchAll(/<label[^>]*>(.*?)<\/label>/g)].map((m) => m[1] ?? "");
    expect(labels).toHaveLength(3);
    for (const label of labels) {
      expect(label).not.toMatch(/[a-z]_[a-z]|[a-z][A-Z]/);
      expect(label).not.toContain("<code");
    }
    expect(labels[0]?.toLowerCase()).toContain((FIELD_WORDS[locale].recipient ?? "").toLowerCase());
    expect(labels[0]?.toLowerCase()).toContain((FIELD_WORDS[locale].email ?? "").toLowerCase());
  }
});
