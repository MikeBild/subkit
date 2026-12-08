import { dictionary } from "../../../desktop/src/shared/i18n";
import { renderedGlossaryText } from "./calm-copy-substitutions.test-support";
import { technicalCopyKeys } from "./calm-copy-technical.test-support";
import { CATALOGS } from "./i18n";
import { AI_PROVIDER_SETUP_COPY } from "./i18n/ai-provider-setup";
import { aiRoleCopy } from "./i18n/ai-role-routes";

function flattenCopy(value: unknown, key: string): Record<string, string> {
  if (typeof value === "string") return { [key]: value };
  if (typeof value === "function") return flattenCopy(value("example", "example", "example"), key);
  if (!value || typeof value !== "object") return {};
  return Object.assign(
    {},
    ...Object.entries(value).map(([name, child]) => flattenCopy(child, `${key}.${name}`)),
  );
}
const desktopTechnicalKeys = new Set(["err.code", "err.url", "err.app", "err.needs"]);

export type Copy = { catalog: string; locale: string; key: string; text: string };
export const copy: Copy[] = (["de", "en"] as const).flatMap((locale) =>
  Object.entries({
    cockpit: {
      ...CATALOGS[locale],
      ...flattenCopy(aiRoleCopy[locale], "aiRoleCopy"),
      ...flattenCopy(AI_PROVIDER_SETUP_COPY[locale], "AI_PROVIDER_SETUP_COPY"),
    },
    desktop: dictionary(locale),
  }).flatMap(([catalog, entries]) =>
    Object.entries(entries).map(([key, text]) => ({ catalog, locale, key, text })),
  ),
);
export function violations(entries: Copy[], rule: "R7" | "R8"): string[] {
  const pattern =
    rule === "R7"
      ? /\{(?:reason|code|error)\}/g
      : /\b(?:Engine|Tokens?|Origins?|Ports?|Bundles?|Schemas?|JSON|HTTP|MCP)\b/gi;
  return entries
    .flatMap((entry) =>
      (entry.catalog === "cockpit" && technicalCopyKeys.has(entry.key)) ||
      (entry.catalog === "desktop" && desktopTechnicalKeys.has(entry.key))
        ? []
        : [
            ...new Set(
              (rule === "R8" ? renderedGlossaryText(entry) : entry.text).match(pattern) ?? [],
            ),
          ].map((term) => JSON.stringify([entry.catalog, entry.locale, entry.key, term])),
    )
    .sort();
}
export function baselineErrors(
  actual: string[],
  allowed: string[],
  ceiling: readonly string[],
): string[] {
  return [
    ...[...new Set(allowed.filter((id, index) => allowed.indexOf(id) !== index))].map(
      (id) => `duplicate: ${id}`,
    ),
    ...actual.filter((id) => !allowed.includes(id)).map((id) => `new: ${id}`),
    ...allowed.filter((id) => !actual.includes(id)).map((id) => `stale: ${id}`),
    ...allowed.filter((id) => !ceiling.includes(id)).map((id) => `growth: ${id}`),
  ];
}
