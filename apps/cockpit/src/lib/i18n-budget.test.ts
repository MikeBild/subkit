import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { CATALOGS } from "@/lib/i18n";

/**
 * Calm UI rule R5, the text budget:
 * - a page intro (`.intro`, `.purpose`, `.lead`) is one sentence of at most 25 words;
 * - a hint or help text (`.help`, `.hint`, `…Help`, `…Hint`) has at most 30 words;
 * - a hint never repeats its label.
 * The allow-lists hold today's remaining offenders. They may only shrink: once a listed
 * key passes, the test asks you to drop it from the list.
 */

const INTRO_KEY = /\.(intro|purpose|lead)$/;
const HINT_KEY = /(?:\.(?:help|hint)|[a-z](?:Help|Hint))$/;
const INTRO_MAX_WORDS = 25;
const HINT_MAX_WORDS = 30;

const INTRO_ALLOWED = new Set([
  "changeReview.intro",
  "connectorOnboarding.lead",
  "instanceSetup.ai.intro",
  "instanceSetup.password.intro",
  "tasks.empty.lead",
  "welcome.ai.intro",
  "workflowOnboarding.lead",
]);

const HINT_ALLOWED = new Set([
  "apiKeys.scopesHint",
  "apps.help",
  "chat.automationCard.upstream.hint",
  "overview.countHelp",
]);

const REPEAT_ALLOWED = new Set<string>(["chat.oauth.startHelp"]);

/** Catalog files other workstreams own; their keys are not held to the shrink check. */
const SHRINK_EXEMPT_FILES = new Set([
  "chat.ts",
  "connector.ts",
  "overview.ts",
  "runs.ts",
  "tasks.ts",
  "tool.ts",
  "workflow.ts",
  "workflow-review.ts",
  "workflow-use.ts",
]);

const ABBREVIATIONS = [
  "z. B.",
  "z.B.",
  "d. h.",
  "u. a.",
  "bzw.",
  "ca.",
  "Mio.",
  "Nr.",
  "etc.",
  "e.g.",
  "i.e.",
  "vs.",
  "approx.",
];

function sentences(text: string): string[] {
  let masked = text;
  for (const abbreviation of ABBREVIATIONS) masked = masked.split(abbreviation).join("ABBR");
  masked = masked.replace(/(\d)\.(\d)/g, "$1,$2").replace(/\.{3}|…/g, "ELLIPSIS");
  return masked
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter((part) => /[\p{L}\d]/u.test(part));
}

function words(text: string): number {
  return text
    .replace(/\{[^}]+\}/g, "x")
    .split(/\s+/)
    .filter((word) => /[\p{L}\d]/u.test(word)).length;
}

const normalize = (text: string) =>
  text
    .toLowerCase()
    .replace(/\{[^}]+\}/g, " ")
    .replace(/[^\p{L}\d]+/gu, " ")
    .trim();

/** The label a hint belongs to: the key without its help suffix, or a sibling title, label or question. */
function labelKeysFor(hintKey: string): string[] {
  const base = hintKey.replace(/(?:\.(?:help|hint)|Help|Hint)$/, "");
  return [base, `${base}.title`, `${base}.label`, `${base}.question`];
}

/** A hint repeats its label when it fits inside the label, or when a label of 3+ words reappears in it. */
function repeatsLabel(label: string, hint: string): boolean {
  const l = normalize(label);
  const h = normalize(hint);
  if (!l || !h) return false;
  if (l.includes(h)) return true;
  return l.split(" ").length >= 3 && ` ${h} `.includes(` ${l} `);
}

type Catalog = Record<string, string>;

const introFails = (catalog: Catalog) =>
  Object.entries(catalog)
    .filter(([key]) => INTRO_KEY.test(key))
    .filter(([, text]) => sentences(text).length > 1 || words(text) > INTRO_MAX_WORDS)
    .map(([key]) => key);

const hintFails = (catalog: Catalog) =>
  Object.entries(catalog)
    .filter(([key]) => HINT_KEY.test(key))
    .filter(([, text]) => words(text) > HINT_MAX_WORDS)
    .map(([key]) => key);

const repeatFails = (catalog: Catalog) =>
  Object.entries(catalog)
    .filter(([key]) => HINT_KEY.test(key))
    .filter(([key, hint]) =>
      labelKeysFor(key).some((labelKey) => {
        const label = catalog[labelKey];
        return label !== undefined && labelKey !== key && repeatsLabel(label, hint);
      }),
    )
    .map(([key]) => key);

const LOCALES = ["de", "en"] as const;
const failing = (check: (catalog: Catalog) => string[]) =>
  new Set(LOCALES.flatMap((locale) => check(CATALOGS[locale])));

function keyFiles(): Map<string, string> {
  const folder = new URL("./i18n/", import.meta.url);
  const files = new Map<string, string>();
  for (const file of readdirSync(folder).filter((name) => name.endsWith(".ts")))
    for (const match of readFileSync(new URL(file, folder), "utf8").matchAll(/^\s+"([^"]+)":/gm))
      if (match[1]) files.set(match[1], file);
  return files;
}

const FILES = keyFiles();
const stale = (allowed: Set<string>, fails: Set<string>) =>
  [...allowed].filter(
    (key) =>
      Object.hasOwn(CATALOGS.en, key) &&
      !fails.has(key) &&
      !SHRINK_EXEMPT_FILES.has(FILES.get(key) ?? ""),
  );

describe("text budget (R5)", () => {
  test("a page intro is one sentence of at most 25 words", () => {
    expect([...failing(introFails)].filter((key) => !INTRO_ALLOWED.has(key))).toEqual([]);
  });

  test("a hint has at most 30 words", () => {
    expect([...failing(hintFails)].filter((key) => !HINT_ALLOWED.has(key))).toEqual([]);
  });

  test("a hint never repeats its label", () => {
    expect([...failing(repeatFails)].filter((key) => !REPEAT_ALLOWED.has(key))).toEqual([]);
  });

  test("the allow-lists only shrink: drop a key once it fits the budget", () => {
    expect(stale(INTRO_ALLOWED, failing(introFails))).toEqual([]);
    expect(stale(HINT_ALLOWED, failing(hintFails))).toEqual([]);
    expect(stale(REPEAT_ALLOWED, failing(repeatFails))).toEqual([]);
  });

  test("the checks catch what they are meant to catch", () => {
    expect(sentences("Etwa z. B. 1.000 Wörter. Und noch einer.")).toHaveLength(2);
    expect(sentences("Lesen: ca. 3 $ je 1 Mio. Tokens")).toHaveLength(1);
    expect(words("Gilt für {name} und alle.")).toBe(5);
    expect(introFails({ "a.intro": "Erster Satz. Zweiter Satz.", "b.intro": "Ein Satz." })).toEqual(
      ["a.intro"],
    );
    expect(
      repeatFails({
        "x.title": "Erste Schritte anzeigen",
        "x.help": "Erste Schritte anzeigen",
        "y.title": "Name",
        "y.help": "So sehen dich andere mit deinem Namen.",
        "z.label": "Neue Notizen speichern",
        "z.hint": "Aus: Neue Notizen speichern endet.",
      }),
    ).toEqual(["x.help", "z.hint"]);
  });
});
