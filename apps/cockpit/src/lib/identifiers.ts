import { escapeMarkdownLinkText } from "@shared/markdown-escape.ts";
import { UUID_SOURCE } from "./presentation";

interface TextSegment {
  text: string;
  code: boolean;
}

const CODE_PATTERN = /(```[\s\S]*?```|``[\s\S]*?``|`[^`\n]*`)/g;

export function splitCodeAndProse(text: string): TextSegment[] {
  const segments: TextSegment[] = [];
  let last = 0;
  for (const match of text.matchAll(CODE_PATTERN)) {
    const start = match.index ?? 0;
    if (start > last) segments.push({ text: text.slice(last, start), code: false });
    segments.push({ text: match[0], code: true });
    last = start + match[0].length;
  }
  if (last < text.length) segments.push({ text: text.slice(last), code: false });
  return segments;
}

export interface ResolvedIdentifier {
  label: string;
  href?: string | null;
}

/** Nouns that only point at the identifier after them; without a name, the pair goes. */
const POINTER_NOUNS = [
  "Unterhaltung",
  "Konversation",
  "Gespräch",
  "Ausführung",
  "Lauf",
  "conversation",
  "execution",
  "task run",
  "Task-Run",
  "run",
].join("|");

const ARTICLES = "der|die|das|den|dem|des|the|a|an";

/**
 * Prepositions that belong to the pointer phrase: when the phrase goes, they go with it, so
 * „ist mit Unterhaltung <id> ein Run verknüpft“ becomes „ist ein Run verknüpft“ and never
 * the broken „ist mit ein Run verknüpft“.
 */
const PREPOSITIONS =
  "mit|in|im|zu|zur|zum|von|vom|für|aus|bei|beim|über|an|am|with|in|to|for|from|of|on|by|at";

const REFERENCE = `(?:\\[([a-z_]+):(${UUID_SOURCE})\\]|\\b(${UUID_SOURCE})(?![0-9a-f]))`;

const PHRASE_PATTERN = new RegExp(
  `((?:\\b(?:${PREPOSITIONS})\\s+)?(?:\\b(?:${ARTICLES})\\s+)?\\b(?:${POINTER_NOUNS})\\s+)?${REFERENCE}`,
  "giu",
);

const BARE_REFERENCE = new RegExp(`^${REFERENCE}$`, "i");

/** Marks text that was dropped, so the space before it can go too. */
const DROPPED = "\uE000";

function bareIdentifier(segment: TextSegment): string | null {
  if (!segment.code || segment.text.startsWith("```")) return null;
  const inner = segment.text.replace(/^`+|`+$/g, "").trim();
  return BARE_REFERENCE.test(inner) ? inner : null;
}

const LINK_TARGET_PATTERN =
  /\]\((?:\\.|[^\\)\n])*\)|(?:https?:\/\/|\/(?:v1|cockpit)\/)[^\s<>`]+|^ {0,3}\[[^\]\n]+\]:[^\n]+/gm;

type Namer = (prefix: string, marked: boolean, id: string) => string;

function nameProse(text: string, name: Namer): string {
  const replace = (prose: string) =>
    prose.replace(
      PHRASE_PATTERN,
      (_all, prefix: string | undefined, _kind, markerId: string | undefined, bareId: string) =>
        name(prefix ?? "", Boolean(markerId), markerId ?? bareId),
    );
  let result = "";
  let end = 0;
  for (const match of text.matchAll(LINK_TARGET_PATTERN)) {
    const start = match.index ?? 0;
    result += replace(text.slice(end, start));
    result += match[0];
    end = start + match[0].length;
  }
  return result + replace(text.slice(end));
}

/**
 * Replaces identifiers in prose with their names. An identifier nobody can name goes together
 * with the noun and the preposition pointing at it ("mit Unterhaltung <id>", "with the
 * run <id>"); a `[conv:<id>]` marker
 * becomes a link or goes; any other identifier becomes `hiddenLabel`. Code keeps its identifiers.
 */
export function nameIdentifiers(
  text: string,
  resolve: (id: string) => ResolvedIdentifier | null,
  hiddenLabel: string,
): string {
  const name: Namer = (prefix, marked, id) => {
    const known = resolve(id);
    if (known) {
      const label = escapeMarkdownLinkText(known.label);
      return prefix + (known.href ? `[${label}](${known.href})` : label);
    }
    return prefix || marked ? DROPPED : hiddenLabel;
  };
  const named = splitCodeAndProse(text)
    .map((segment) => {
      const bare = bareIdentifier(segment);
      if (bare) {
        const match = BARE_REFERENCE.exec(bare);
        return name("", Boolean(match?.[2]), match?.[2] ?? match?.[3] ?? bare);
      }
      if (segment.code) return segment.text;
      return nameProse(segment.text, name);
    })
    .join("");
  if (!named.includes(DROPPED)) return named;
  return named.replace(/(^|\n)\uE000[ \t]*/g, "$1").replace(/[ \t]*\uE000/g, "");
}
