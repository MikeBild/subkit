import { isJsonObject, type JsonObject, type JsonValue } from "../protocol/json-pointer.ts";

export interface ValueFormat {
  readonly unit?: string | undefined;
  readonly format?:
    | {
        readonly style?: "number" | "currency" | "percent" | "duration" | undefined;
        readonly currency?: string | undefined;
      }
    | undefined;
}

export const MAX_STATS = 4;
const MAX_HEADLINE = 120;
const HEADLINE_KEYS = ["headline", "title", "name", "subject", "summary", "label"] as const;
const ACRONYMS: Readonly<Record<string, string>> = {
  id: "ID",
  url: "URL",
  uri: "URI",
  uuid: "UUID",
  api: "API",
  iban: "IBAN",
  vat: "VAT",
  kpi: "KPI",
};
const ISO_DATE = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;

const currency = (code: string): ValueFormat => ({ format: { style: "currency", currency: code } });
const unit = (symbol: string): ValueFormat => ({ unit: symbol });

const UNITS: Readonly<Record<string, ValueFormat>> = {
  c: unit("°C"),
  celsius: unit("°C"),
  f: unit("°F"),
  fahrenheit: unit("°F"),
  prozent: { format: { style: "percent" } },
  percent: { format: { style: "percent" } },
  pct: { format: { style: "percent" } },
  eur: currency("EUR"),
  euro: currency("EUR"),
  usd: currency("USD"),
  gbp: currency("GBP"),
  chf: currency("CHF"),
  ms: { format: { style: "duration" } },
  sec: unit("s"),
  seconds: unit("s"),
  sekunden: unit("s"),
  min: unit("min"),
  minutes: unit("min"),
  minuten: unit("min"),
  km: unit("km"),
  kmh: unit("km/h"),
  kg: unit("kg"),
  kb: unit("KB"),
  mb: unit("MB"),
  gb: unit("GB"),
  kwh: unit("kWh"),
  mm: unit("mm"),
  cm: unit("cm"),
};

export function keyWords(key: string): string[] {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .split(/[\s_\-.]+/)
    .filter((word) => word.length > 0);
}

function capitalize(word: string): string {
  const lower = word.toLowerCase();
  const acronym = ACRONYMS[lower];
  if (acronym) return acronym;
  return word.charAt(0).toUpperCase() + word.slice(1);
}

export function fieldLabel(key: string): string {
  const words = keyWords(key);
  return words.length === 0 ? key : words.map(capitalize).join(" ");
}

export interface FieldMeaning {
  readonly label: string;
  readonly format: ValueFormat;
}

export function fieldMeaning(key: string): FieldMeaning {
  const words = keyWords(key);
  const last = words.at(-1)?.toLowerCase();
  const format = words.length >= 2 && last ? UNITS[last] : undefined;
  if (!format) return { label: fieldLabel(key), format: {} };
  return { label: words.slice(0, -1).map(capitalize).join(" "), format };
}

export interface RecordHeadline {
  readonly key: string;
  readonly label: string;
  readonly text: string;
}

export interface RecordStat {
  readonly key: string;
  readonly label: string;
  readonly value: number;
  readonly format: ValueFormat;
}

export interface RecordField {
  readonly key: string;
  readonly label: string;
  readonly value: JsonValue;
  readonly format: ValueFormat;
}

export interface RecordView {
  readonly headline: RecordHeadline | null;
  readonly stats: readonly RecordStat[];
  readonly fields: readonly RecordField[];
}

const isNumber = (value: JsonValue): value is number =>
  typeof value === "number" && Number.isFinite(value);

function isHeadlineText(value: JsonValue): value is string {
  if (typeof value !== "string") return false;
  const text = value.trim();
  return (
    text.length > 0 &&
    text.length <= MAX_HEADLINE &&
    !text.includes("\n") &&
    !ISO_DATE.test(text) &&
    !/^[a-z][a-z0-9+.-]*:\/\//i.test(text)
  );
}

function headlineKey(value: JsonObject): string | null {
  const keys = Object.keys(value);
  const named = keys.find(
    (key) =>
      HEADLINE_KEYS.includes(key.toLowerCase() as (typeof HEADLINE_KEYS)[number]) &&
      isHeadlineText(value[key] ?? null),
  );
  if (named) return named;
  return (
    keys.find((key) => {
      const entry = value[key] ?? null;
      return isHeadlineText(entry) && /\s/.test(entry.trim());
    }) ?? null
  );
}

export type FieldTitles = Readonly<Record<string, string>>;

const MAX_TITLE = 40;

const asObject = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const shortText = (value: unknown, max: number): string | null => {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text && text.length <= max && !text.includes("\n") ? text : null;
};

function propertyTitle(property: Record<string, unknown>, lang: string): string | null {
  const localized = asObject(property["x-title"]);
  return (
    shortText(localized?.[lang], MAX_TITLE * 2) ??
    shortText(property.title, MAX_TITLE * 2) ??
    shortText(property.description, MAX_TITLE)
  );
}

export function schemaFieldTitles(schema: unknown, lang: string): FieldTitles {
  const root = asObject(schema);
  const object = root?.type === "array" ? asObject(root.items) : root;
  const properties = asObject(object?.properties);
  if (!properties) return {};
  const titles: Record<string, string> = {};
  for (const [key, raw] of Object.entries(properties)) {
    const property = asObject(raw);
    const title = property ? propertyTitle(property, lang) : null;
    if (title) titles[key] = title;
  }
  return titles;
}

export function recordView(value: JsonObject, titles: FieldTitles = {}): RecordView {
  const headKey = headlineKey(value);
  const stats: RecordStat[] = [];
  const fields: RecordField[] = [];
  for (const [key, entry] of Object.entries(value)) {
    if (key === headKey) continue;
    const meaning = fieldMeaning(key);
    const label = titles[key] ?? meaning.label;
    if (isNumber(entry) && stats.length < MAX_STATS) {
      stats.push({ key, label, value: entry, format: meaning.format });
      continue;
    }
    fields.push({ key, label, value: entry, format: meaning.format });
  }
  const headText = headKey ? value[headKey] : null;
  return {
    headline:
      headKey && typeof headText === "string"
        ? { key: headKey, label: titles[headKey] ?? fieldLabel(headKey), text: headText.trim() }
        : null,
    stats,
    fields,
  };
}

export function isRecordLike(value: JsonValue): value is JsonObject {
  if (!isJsonObject(value)) return false;
  const entries = Object.values(value);
  if (entries.length === 0) return false;
  const nested = entries.filter((entry) => entry !== null && typeof entry === "object").length;
  return entries.length - nested > nested;
}
