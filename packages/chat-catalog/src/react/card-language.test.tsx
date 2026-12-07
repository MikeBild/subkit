import { expect, test } from "bun:test";
import { type UiLang, UiProvider, uiDicts } from "@ui/lib/ui-context";
import { TooltipProvider } from "@ui/molecules/tooltip";
import { renderToStaticMarkup } from "react-dom/server";
import type { Card } from "../cards/kinds.ts";
import { ALL_SAMPLE_CARDS } from "../cards/samples.ts";
import { cardToSurface } from "../cards/to-surface.ts";
import { A2uiSurface } from "./A2uiSurface.tsx";
import { createSurfaceStore } from "./surface-store.ts";

const MACHINE_KEYS = new Set([
  "id",
  "ref",
  "kind",
  "state",
  "outcome",
  "phase",
  "delivery",
  "type",
  "align",
  "key",
  "escape",
  "role",
  "effect",
  "status",
  "link",
]);

const RAW_WORDS =
  /\b(ok|denied|failed|succeeded|pending|running|partial|fulfilled|open|draft|trigger|none|true|false|null|undefined)\b/;
const ENGLISH_WORDS =
  /\b(the|and|with|your|save|cancel|approve|decline|steps?|send|copy|show|hide|done|enable|report|confirm|reply|change|sent|rows?|of)\b/i;

function contentStrings(value: unknown, key = "", out: string[] = []): string[] {
  if (typeof value === "string") {
    if (!MACHINE_KEYS.has(key)) out.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) contentStrings(item, key, out);
  } else if (value && typeof value === "object") {
    for (const [inner, item] of Object.entries(value)) contentStrings(item, inner, out);
  }
  return out;
}

function chrome(card: Card, lang: UiLang): string {
  const store = createSurfaceStore([cardToSurface(card, uiDicts[lang].catalog)]);
  const html = renderToStaticMarkup(
    <UiProvider lang={lang} now={() => Date.parse("2026-12-06T12:00:00Z")}>
      <TooltipProvider>
        <A2uiSurface store={store} surfaceId={card.id} onAction={() => {}} />
      </TooltipProvider>
    </UiProvider>,
  );
  const attributes = [...html.matchAll(/(?:aria-label|title|placeholder)="([^"]*)"/g)].map(
    (match) => match[1] ?? "",
  );
  let text = `${html.replace(/<[^>]+>/g, " ")} ${attributes.join(" ")}`
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
  const strings = contentStrings(card).sort((a, b) => b.length - a.length);
  for (const content of strings) text = text.split(content).join(" ");
  return text
    .replace(/\*\*[^*]+\*\*/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

for (const lang of ["de", "en"] as const) {
  for (const card of ALL_SAMPLE_CARDS) {
    test(`${lang} › the ${card.kind} card shows no raw identifier or outcome word`, () => {
      const text = chrome(card, lang);
      expect(text).not.toMatch(/\b[a-z]+_[a-z_]+\b/);
      expect(text).not.toMatch(RAW_WORDS);
      if (lang === "de") expect(text).not.toMatch(ENGLISH_WORDS);
    });
  }
}
