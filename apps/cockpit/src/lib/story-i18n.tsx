import type { Decorator } from "@storybook/react-vite";
import { type Locale, type TranslationKey, translate, translatePlural } from "@/lib/i18n";
import { I18nContext, type I18nValue } from "@/lib/i18n-context";

const i18n = (locale: Locale): I18nValue => ({
  locale,
  preference: locale,
  setPreference: () => undefined,
  t: (key, values) => translate(locale, key, values),
  tn: (key, count, values) => translatePlural(locale, key, count, values),
  dateTime: (value) => String(value),
});

const storyLocale = (globals: Record<string, unknown>): Locale =>
  globals.locale === "en" ? "en" : "de";

export const storyText = (
  globals: Record<string, unknown>,
  key: TranslationKey,
  values?: Record<string, string | number>,
): string => translate(storyLocale(globals), key, values);

export const withI18n: Decorator = (Story, context) => (
  <I18nContext.Provider value={i18n(storyLocale(context.globals))}>
    <Story />
  </I18nContext.Provider>
);
