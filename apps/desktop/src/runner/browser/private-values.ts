import { HIDDEN_VALUE } from "@shared/device/hidden-value.ts";
import { pageAddress } from "@shared/device/page-address.ts";

const FIELD_LINE =
  /^(\s*-\s*(?:textbox|searchbox|combobox|spinbutton)(?:\s+"(?:[^"\\]|\\.)*")?\s*\[[^\]]*\]:\s*)(\S.*)$/u;
const NAMED_LINE = /^(\s*-\s*[A-Za-z]+\s+)("(?:[^"\\]|\\.)*")(.*)$/u;
const PLAIN_WORDS = /^(?:[\p{L}\s,'\u2019-]|\.(?=\s|$))*$/u;
const PHONE_LIKE = /^[+\d\s()./-]+$/u;
const ROLE = /^[a-z]{2,20}$/iu;
const MAX_VALUES = 200;
const MIN_EVERYWHERE = 4;
const MIN_SECRET = 3;
const MIN_PHONE_DIGITS = 7;
const SNAPSHOT_SYNTAX = String.raw`ref=e\d+|^\s*-\s*(?:alert|alertdialog|button|cell|checkbox|combobox|dialog|form|generic|gridcell|heading|image|img|link|list|listbox|listitem|main|menu|menuitem|navigation|option|paragraph|radio|region|row|searchbox|slider|spinbutton|StaticText|switch|tab|table|text|textbox)(?=[\s:]|$)`;

export const FIELD_VALUES_SCRIPT = `JSON.stringify((() => {
  const found = [];
  const skip = ["hidden", "checkbox", "radio", "button", "submit", "reset", "image", "file", "range", "color"];
  const visit = (root, depth) => {
    if (depth > 8 || found.length >= ${MAX_VALUES}) return;
    for (const el of root.querySelectorAll("*")) {
      if (el.shadowRoot) visit(el.shadowRoot, depth + 1);
      if (el.tagName === "IFRAME" || el.tagName === "FRAME") {
        let inner = null;
        try { inner = el.contentDocument; } catch (error) { inner = null; }
        if (inner) visit(inner, depth + 1);
      }
      const field = el.tagName === "INPUT" || el.tagName === "TEXTAREA";
      if (!field || skip.includes(el.type)) continue;
      if (typeof el.value === "string" && el.value.trim() !== "")
        found.push({
          value: el.value,
          secret: el.type === "password" || /password|one-time-code|(?:^|\\s)cc-/i.test(el.autocomplete || ""),
        });
    }
  };
  visit(document, 0);
  return found.slice(0, ${MAX_VALUES});
})())`;

export interface FieldValue {
  readonly value: string;
  readonly secret: boolean;
}

export interface PrivateValues {
  readonly alone: Set<string>;
  readonly everywhere: Set<string>;
  readonly separate: Set<string>;
}

export function privateValues(): PrivateValues {
  return { alone: new Set(), everywhere: new Set(), separate: new Set() };
}

export function rememberValue(values: PrivateValues, value: string, secret = false): void {
  for (const line of value.split(/\r?\n/u).map((part) => part.trim())) {
    if (line.length === 0) continue;
    values.alone.add(line);
    if (line.length >= MIN_EVERYWHERE && (secret || !PLAIN_WORDS.test(line)))
      values.everywhere.add(line);
    else if (secret && line.length >= MIN_SECRET) values.separate.add(line);
  }
}

export function fieldValues(raw: string | null): FieldValue[] | null {
  if (raw === null) return null;
  try {
    const values: unknown = JSON.parse(raw);
    if (!Array.isArray(values)) return null;
    return values.flatMap((entry) => {
      const { value, secret } = Object(entry) as { value?: unknown; secret?: unknown };
      return typeof value === "string" ? [{ value, secret: secret === true }] : [];
    });
  } catch {
    return null;
  }
}

export function snapshotValues(text: string): string[] {
  return text.split("\n").flatMap((line) => FIELD_LINE.exec(line)?.[2]?.trim() ?? []);
}

function unquoted(text: string): string {
  try {
    return String(JSON.parse(text));
  } catch {
    return text.slice(1, -1);
  }
}

function spellings(value: string): string[] {
  const encoded = encodeURIComponent(value.toWellFormed());
  return [value, JSON.stringify(value).slice(1, -1), encoded, encoded.replaceAll("%20", "+")];
}

function pattern(value: string): string {
  const digits = value.replace(/\D/gu, "");
  if (PHONE_LIKE.test(value) && digits.length >= MIN_PHONE_DIGITS)
    return String.raw`(?<!\d)${[...digits].join(String.raw`[\s().\/-]{0,3}`)}(?!\d)`;
  if (digits === value) return String.raw`(?<!\d)${value}(?!\d)`;
  return [...new Set(spellings(value))].map((entry) => RegExp.escape(entry)).join("|");
}

function separatePattern(value: string): string {
  return String.raw`(?<![\p{L}\p{N}])${RegExp.escape(value)}(?![\p{L}\p{N}])`;
}

function standsAlone(text: string, values: PrivateValues): boolean {
  const lines = text.split(/\r?\n/u).flatMap((line) => line.trim() || []);
  return lines.length > 0 && lines.every((line) => values.alone.has(line));
}

export function hideValues(text: string, values: PrivateValues): string {
  if (values.alone.size === 0) return text;
  const alone = text
    .split("\n")
    .map((line) => {
      const field = FIELD_LINE.exec(line);
      if (field && standsAlone(field[2] as string, values)) return `${field[1]}${HIDDEN_VALUE}`;
      const named = NAMED_LINE.exec(line);
      if (named && standsAlone(unquoted(named[2] as string), values))
        return `${named[1]}"${HIDDEN_VALUE}"${named[3]}`;
      return standsAlone(line, values) ? HIDDEN_VALUE : line;
    })
    .join("\n");
  const patterns = [
    ...[...values.everywhere].toSorted((a, b) => b.length - a.length).map(pattern),
    ...[...values.separate].map(separatePattern),
  ];
  if (patterns.length === 0) return alone;
  const kept = `${RegExp.escape(HIDDEN_VALUE)}|${SNAPSHOT_SYNTAX}`;
  return alone.replace(
    new RegExp(`(${kept})|${patterns.join("|")}`, "gimu"),
    (found, syntax: string | undefined) => (syntax === undefined ? HIDDEN_VALUE : found),
  );
}

export function hideEverywhere(output: unknown, values: PrivateValues): unknown {
  if (typeof output === "string") return hideValues(output, values);
  if (Array.isArray(output)) return output.map((entry) => hideEverywhere(entry, values));
  if (typeof output !== "object" || output === null) return output;
  return Object.fromEntries(
    Object.entries(output).map(([key, value]) => [
      key,
      key === "role" && ROLE.test(String(value)) ? value : hideEverywhere(value, values),
    ]),
  );
}

export function privateAddress(url: string, values: PrivateValues): string;
export function privateAddress(url: string | null, values: PrivateValues): string | null;
export function privateAddress(url: string | null, values: PrivateValues): string | null {
  const shown = pageAddress(url);
  if (shown === null || values.alone.size === 0 || !URL.canParse(shown)) return shown;
  const address = new URL(shown);
  for (const [name, value] of [...address.searchParams])
    if (values.alone.has(value.trim())) address.searchParams.delete(name);
  return address.href;
}
