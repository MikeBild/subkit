import { dictionary } from "../../../desktop/src/shared/i18n";
import { CATALOGS } from "./i18n";

export type Copy = { catalog: string; locale: string; key: string; text: string };
export const copy: Copy[] = (["de", "en"] as const).flatMap((locale) =>
  Object.entries({ cockpit: CATALOGS[locale], desktop: dictionary(locale) }).flatMap(
    ([catalog, entries]) =>
      Object.entries(entries).map(([key, text]) => ({ catalog, locale, key, text })),
  ),
);
const technical = (key: string) => /(?:^|\.)(?:technical|tech)(?:\.|$)/i.test(key);
export function violations(entries: Copy[], rule: "R7" | "R8"): string[] {
  const pattern =
    rule === "R7"
      ? /\{(?:reason|code|error)\}/g
      : /\b(?:Engine|Tokens?|Origins?|Ports?|Bundles?|Schemas?|JSON|HTTP|MCP)\b/gi;
  return entries
    .flatMap((entry) =>
      technical(entry.key)
        ? []
        : [...new Set(entry.text.match(pattern) ?? [])].map((term) =>
            JSON.stringify([entry.catalog, entry.locale, entry.key, term]),
          ),
    )
    .sort();
}
export function baselineErrors(
  actual: string[],
  allowed: string[],
  ceiling: readonly string[],
): string[] {
  return [
    ...actual.filter((id) => !allowed.includes(id)).map((id) => `new: ${id}`),
    ...allowed.filter((id) => !actual.includes(id)).map((id) => `stale: ${id}`),
    ...allowed.filter((id) => !ceiling.includes(id)).map((id) => `growth: ${id}`),
  ];
}
