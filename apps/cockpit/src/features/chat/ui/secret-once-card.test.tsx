import { expect, test } from "bun:test";
import { TooltipProvider } from "@ui/molecules/tooltip";
import { renderToStaticMarkup } from "react-dom/server";
import { type Locale, translate, translatePlural } from "@/lib/i18n";
import { I18nContext, type I18nValue } from "@/lib/i18n-context";
import { maskedSecret, secretOnceOf } from "../model/secret-once";
import { SecretOnceView } from "./secret-once-card";

const KEY = "wf_live_abcdefghijklmnopqrstuvwxyz012345";

function render(locale: Locale, hidden: boolean): string {
  const i18n = {
    locale,
    preference: locale,
    setPreference() {},
    t: (key, values) => translate(locale, key, values),
    tn: (key, count, values) => translatePlural(locale, key, count, values),
    dateTime: (date) => String(date),
  } as I18nValue;
  return renderToStaticMarkup(
    <I18nContext.Provider value={i18n}>
      <TooltipProvider>
        <SecretOnceView
          secret={{ id: "secret-1", label: "claude-desktop", value: KEY }}
          hidden={hidden}
          onHide={() => {}}
        />
      </TooltipProvider>
    </I18nContext.Provider>,
  );
}

test("a key from the chat arrives as a secret-once card, not as text (F015)", () => {
  expect(
    secretOnceOf({
      type: "data_part",
      data_type: "secret_once",
      payload: { id: "secret-1", call_id: "c1", label: "claude-desktop", value: KEY },
    }),
  ).toEqual({ id: "secret-1", label: "claude-desktop", value: KEY });
  expect(secretOnceOf({ type: "data_part", data_type: "card", payload: {} })).toBeNull();
  expect(
    secretOnceOf({ type: "data_part", data_type: "secret_once", payload: { id: "x" } }),
  ).toBeNull();
});

test("the card shows the key once with copy and the note, in German and English", () => {
  const de = render("de", false);
  expect(de).toContain(KEY);
  expect(de).toContain("Nur jetzt sichtbar");
  expect(de).toContain("claude-desktop ist bereit");
  expect(render("en", false)).toContain("Only visible now");
});

test("after hiding, the key is masked for good", () => {
  const hidden = render("de", true);
  expect(hidden).not.toContain(KEY);
  expect(hidden).toContain(maskedSecret(KEY));
  expect(maskedSecret(KEY)).toBe("wf_live_abcd••••");
});
