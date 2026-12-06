import { de } from "../../../ui/src/i18n/de.ts";
import { en } from "../../../ui/src/i18n/en.ts";
import type { CardLabels } from "../cards/labels.ts";

export type ChannelLocale = "de" | "en";

export function channelLabels(locale: ChannelLocale): CardLabels {
  return locale === "de" ? de.catalog : en.catalog;
}
