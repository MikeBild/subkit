import { HIDDEN_VALUE } from "@shared/device/hidden-value.ts";
import { pageAddress } from "@shared/device/page-address.ts";
import { SECRET_FIELD_FUNCTION } from "./field-kind.ts";

const FIELD_LINE =
  /^(\s*-\s*(?:textbox|searchbox|combobox|spinbutton)(?:\s+"(?:[^"\\]|\\.)*")?\s*\[[^\]]*\]:\s*)(\S.*)$/u;
const NAMED_LINE = /^(\s*-\s*[A-Za-z]+\s+)("(?:[^"\\]|\\.)*")(.*)$/u;
const PLAIN_WORDS = /^(?:[\p{L}\s,'\u2019-]|\.(?=\s|$))*$/u;
const PHONE_LIKE = /^[+\d\s()./-]+$/u;
const ROLE = /^[a-z]{2,20}$/iu;
const MAX_VALUES = 200;
const MIN_EVERYWHERE = 4;
const MIN_SECRET = 3;
const MAX_EVERYWHERE = 300;
const MAX_SECRET = 2_000;
const MAX_SECRET_TEXT = 20_000;
const MAX_FIELD_LINES = 300;
const MAX_FROM_FIELDS = 500;
const MAX_PATTERN = 20_000;
const MIN_SPACED_DIGITS = 6;
const ACCOUNT_LIKE = /^[a-z]{2}\d{2}[a-z0-9]{10,30}$/iu;
const SNAPSHOT_SYNTAX = String.raw`ref=e\d+|^[^\S\n]*-[^\S\n]*(?:alert|alertdialog|button|cell|checkbox|combobox|dialog|form|generic|gridcell|heading|image|img|link|list|listbox|listitem|main|menu|menuitem|navigation|option|paragraph|radio|region|row|searchbox|slider|spinbutton|StaticText|switch|tab|table|text|textbox)(?=[\s:]|$)`;

export const FIELD_VALUES_SCRIPT = `JSON.stringify((() => {
  ${SECRET_FIELD_FUNCTION}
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
          secret: secretField(el),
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
  secret_text: number;
}

export function privateValues(): PrivateValues {
  return { alone: new Set(), everywhere: new Set(), separate: new Set(), secret_text: 0 };
}

export function rememberValue(values: PrivateValues, value: string, secret = false): void {
  for (const line of value.split(/\r?\n/u).map((part) => part.trim())) {
    if (line.length === 0) continue;
    values.alone.add(line);
    if (line.length > (secret ? MAX_SECRET : MAX_EVERYWHERE)) continue;
    if (secret && !values.everywhere.has(line)) {
      if (values.secret_text + line.length > MAX_SECRET_TEXT) continue;
      values.secret_text += line.length;
    }
    if (line.length >= MIN_EVERYWHERE && (secret || !PLAIN_WORDS.test(line)))
      values.everywhere.add(line);
    else if (secret && line.length >= MIN_SECRET) values.separate.add(line);
  }
}

export function rememberField(values: PrivateValues, { value, secret }: FieldValue): void {
  for (const [index, line] of value.split(/\r?\n/u).entries()) {
    const room = index < MAX_FIELD_LINES && values.everywhere.size < MAX_FROM_FIELDS;
    if (room || (secret && index === 0)) rememberValue(values, line, secret);
    else if (line.trim().length > 0) values.alone.add(line.trim());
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

function spaced(characters: string): string {
  return [...characters].join(String.raw`[\s().\/-]{0,3}`);
}

function numberPattern(value: string): string {
  const digits = value.replace(/\D/gu, "");
  const exact = String.raw`(?<!\d)${spaced(digits)}(?!\d)`;
  if (/^0[1-9]\d{7,}$/u.test(digits)) return `${exact}|${spaced(digits.slice(1))}(?!\\d)`;
  const country = /^(?:\s*\+|00)/u.test(value) ? digits.replace(/^00/u, "") : "";
  const national = [1, 2, 3]
    .map((code) => country.slice(code))
    .filter((rest) => rest.length >= 8)
    .map((rest) => String.raw`(?<!\d)0?${spaced(rest)}(?!\d)`);
  const international = country ? [String.raw`(?<!\d)${spaced(country)}(?!\d)`] : [];
  return [exact, ...international, ...national].join("|");
}

function pattern(value: string): string {
  const digits = value.replace(/\D/gu, "");
  if (PHONE_LIKE.test(value) && digits.length >= MIN_SPACED_DIGITS) return numberPattern(value);
  if (digits === value) return String.raw`(?<!\d)${value}(?!\d)`;
  const account = value.replace(/\s/gu, "");
  if (ACCOUNT_LIKE.test(account)) return [...account].join(String.raw`[^\S\n]?`);
  return [...new Set(spellings(value))].map((entry) => RegExp.escape(entry)).join("|");
}

function separatePattern(value: string): string {
  return String.raw`(?<![\p{L}\p{N}])${RegExp.escape(value)}(?![\p{L}\p{N}])`;
}

function standsAlone(text: string, values: PrivateValues): boolean {
  const lines = text.split(/\r?\n/u).flatMap((line) => line.trim() || []);
  return lines.length > 0 && lines.every((line) => values.alone.has(line));
}

function grouped(patterns: readonly string[]): RegExp[] {
  const groups: string[][] = [];
  let size = MAX_PATTERN;
  for (const entry of patterns) {
    if (size + entry.length > MAX_PATTERN) {
      groups.push([]);
      size = 0;
    }
    groups.at(-1)?.push(entry);
    size += entry.length;
  }
  const kept = `${RegExp.escape(HIDDEN_VALUE)}|${SNAPSHOT_SYNTAX}`;
  return groups.map((group) => new RegExp(`(${kept})|${group.join("|")}`, "gimu"));
}

const compiled = new WeakMap<PrivateValues, { size: number; expressions: RegExp[] }>();

function expressionsFor(values: PrivateValues): RegExp[] {
  const size = values.everywhere.size + values.separate.size;
  const before = compiled.get(values);
  if (before?.size === size) return before.expressions;
  const expressions = grouped([
    ...[...values.everywhere].toSorted((a, b) => b.length - a.length).map(pattern),
    ...[...values.separate].map(separatePattern),
  ]);
  compiled.set(values, { size, expressions });
  return expressions;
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
  return expressionsFor(values).reduce(
    (shown, expression) =>
      shown.replace(expression, (found, syntax: string | undefined) =>
        syntax === undefined ? HIDDEN_VALUE : found,
      ),
    alone,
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
