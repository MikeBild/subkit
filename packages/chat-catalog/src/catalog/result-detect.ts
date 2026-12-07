import Papa from "papaparse";
import { isJsonObject, type JsonObject, type JsonValue } from "../protocol/json-pointer.ts";
import { isRecordLike, type RecordView, recordView } from "./record.ts";
import type { ResultFile, ResultPayload, ResultSheet } from "./result.ts";
import type { ChartData } from "./values.ts";

export const RESULT_FORMATS = [
  "table",
  "series",
  "record",
  "json",
  "scalar",
  "csv",
  "sheets",
  "xml",
  "html",
  "markdown",
  "pdf",
  "image",
  "audio",
  "video",
  "text",
  "file",
  "empty",
] as const;
export type ResultFormat = (typeof RESULT_FORMATS)[number];

export interface ResultTable {
  readonly columns: readonly string[];
  readonly rows: readonly JsonObject[];
}

export type ScalarKind = "number" | "currency" | "date" | "boolean" | "null" | "text";

export type ResultShape =
  | { readonly format: "table"; readonly table: ResultTable }
  | { readonly format: "series"; readonly table: ResultTable; readonly chart: ChartData }
  | { readonly format: "record"; readonly value: JsonObject; readonly view: RecordView }
  | { readonly format: "json"; readonly value: JsonValue }
  | {
      readonly format: "scalar";
      readonly value: string | number | boolean | null;
      readonly kind: ScalarKind;
    }
  | { readonly format: "csv"; readonly table: ResultTable; readonly text: string }
  | { readonly format: "sheets"; readonly sheets: readonly ResultSheet[] }
  | { readonly format: "xml" | "html" | "markdown" | "text"; readonly text: string }
  | { readonly format: "pdf" | "image" | "audio" | "video" | "file"; readonly file: ResultFile }
  | { readonly format: "empty" };

type Kind =
  | "json"
  | "csv"
  | "sheets"
  | "xml"
  | "html"
  | "markdown"
  | "pdf"
  | "image"
  | "audio"
  | "video"
  | "text"
  | "binary";

const MAX_COLUMNS = 50;
const MAX_SERIES = 6;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;

export function kindOfMime(mime: string | undefined): Kind | null {
  if (!mime) return null;
  const type = mime.split(";")[0]?.trim().toLowerCase() ?? "";
  if (type === "application/json" || type.endsWith("+json")) return "json";
  if (type === "text/csv" || type === "application/csv" || type === "text/tab-separated-values")
    return "csv";
  if (
    type === "application/vnd.ms-excel" ||
    type === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  )
    return "sheets";
  if (type === "text/html" || type === "application/xhtml+xml") return "html";
  if (type === "application/xml" || type === "text/xml" || type.endsWith("+xml")) {
    return type === "image/svg+xml" ? "image" : "xml";
  }
  if (type === "text/markdown" || type === "text/x-markdown") return "markdown";
  if (type === "application/pdf") return "pdf";
  if (type.startsWith("image/")) return "image";
  if (type.startsWith("audio/")) return "audio";
  if (type.startsWith("video/")) return "video";
  if (type.startsWith("text/")) return "text";
  return "binary";
}

const EXTENSIONS: Readonly<Record<string, Kind>> = {
  json: "json",
  csv: "csv",
  tsv: "csv",
  xls: "sheets",
  xlsx: "sheets",
  xml: "xml",
  html: "html",
  htm: "html",
  md: "markdown",
  markdown: "markdown",
  pdf: "pdf",
  png: "image",
  jpg: "image",
  jpeg: "image",
  gif: "image",
  webp: "image",
  avif: "image",
  svg: "image",
  mp3: "audio",
  wav: "audio",
  ogg: "audio",
  m4a: "audio",
  mp4: "video",
  webm: "video",
  mov: "video",
  txt: "text",
  log: "text",
};

export function kindOfName(name: string | undefined): Kind | null {
  const extension = name?.toLowerCase().match(/\.([a-z0-9]{1,8})$/)?.[1];
  return extension ? (EXTENSIONS[extension] ?? null) : null;
}

const parseJson = (text: string): JsonValue | undefined => {
  try {
    return JSON.parse(text) as JsonValue;
  } catch {
    return undefined;
  }
};

export function parseCsv(text: string): ResultTable | null {
  const parsed = Papa.parse<Record<string, string>>(text.trim(), {
    header: true,
    skipEmptyLines: true,
  });
  const columns = (parsed.meta.fields ?? []).filter((field) => field !== "").slice(0, MAX_COLUMNS);
  if (columns.length === 0) return null;
  const rows = parsed.data.map((row) =>
    Object.fromEntries(columns.map((column) => [column, row[column] ?? null])),
  );
  return { columns, rows };
}

function looksLikeCsv(text: string): boolean {
  const lines = text.trim().split(/\r?\n/).slice(0, 10);
  if (lines.length < 2) return false;
  const sample = Papa.parse<string[]>(lines.join("\n"), { header: false });
  const widths = sample.data.map((row) => row.length);
  const first = widths[0] ?? 0;
  return first >= 2 && sample.errors.length === 0 && widths.every((width) => width === first);
}

function sniffText(text: string): Kind {
  const head = text.trimStart().slice(0, 512).toLowerCase();
  if (head.startsWith("{") || head.startsWith("[")) {
    if (parseJson(text) !== undefined) return "json";
  }
  if (
    head.startsWith("<!doctype html") ||
    head.startsWith("<html") ||
    /^<(body|div|p|table)\b/.test(head)
  )
    return "html";
  if (head.startsWith("<?xml") || /^<[a-z_][\w.:-]*[\s>/]/.test(head)) return "xml";
  if (/^(#{1,6} |[-*] |\d+\. |> |```)/m.test(text) || /\[[^\]]+\]\([^)]+\)/.test(text))
    return "markdown";
  if (looksLikeCsv(text)) return "csv";
  return "text";
}

export function tableOf(value: JsonValue): ResultTable | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  if (value.every(isJsonObject)) {
    const columns: string[] = [];
    for (const row of value)
      for (const key of Object.keys(row))
        if (!columns.includes(key) && columns.length < MAX_COLUMNS) columns.push(key);
    return columns.length > 0 ? { columns, rows: value } : null;
  }
  if (value.every((item) => item === null || typeof item !== "object"))
    return { columns: ["value"], rows: value.map((item) => ({ value: item })) };
  return null;
}

const isNumeric = (value: JsonValue | undefined) =>
  typeof value === "number" && Number.isFinite(value);
const isLabel = (value: JsonValue | undefined) => typeof value === "string" && value.length <= 80;

export function seriesOf(table: ResultTable, title: string): ChartData | null {
  const { rows, columns } = table;
  if (rows.length < 2 || rows.length > 500) return null;
  const numeric = columns.filter((column) => rows.every((row) => isNumeric(row[column])));
  const labels = columns.filter((column) => rows.every((row) => isLabel(row[column])));
  const label = labels[0];
  if (!label || numeric.length === 0 || labels.length + numeric.length !== columns.length)
    return null;
  const categories = rows.map((row) => String(row[label]));
  if (new Set(categories).size !== categories.length) return null;
  const overTime = categories.every((category) => ISO_DATE.test(category));
  return {
    type: overTime ? "line" : "bar",
    title,
    ...(overTime ? { dates: true } : {}),
    categories,
    xLabel: label,
    series: numeric.slice(0, MAX_SERIES).map((column) => ({
      name: column,
      data: rows.map((row, index) => ({
        label: categories[index] ?? "",
        value: Number(row[column]),
      })),
    })),
  };
}

export function scalarKind(value: string | number | boolean | null, currency?: string): ScalarKind {
  if (value === null) return "null";
  if (typeof value === "boolean") return "boolean";
  if (typeof value === "number") return currency ? "currency" : "number";
  if (ISO_DATE.test(value.trim()) && !Number.isNaN(Date.parse(value))) return "date";
  return "text";
}

function shapeOfValue(value: JsonValue, payload: ResultPayload): ResultShape {
  if (value === null || typeof value !== "object")
    return { format: "scalar", value, kind: scalarKind(value, payload.currency) };
  const table = tableOf(value);
  if (table) {
    const chart = seriesOf(table, payload.name ?? "");
    return chart ? { format: "series", table, chart } : { format: "table", table };
  }
  if (isRecordLike(value)) return { format: "record", value, view: recordView(value) };
  return { format: "json", value };
}

function shapeOfText(kind: Kind, text: string, payload: ResultPayload): ResultShape {
  switch (kind) {
    case "json": {
      const value = parseJson(text);
      return value === undefined ? { format: "text", text } : shapeOfValue(value, payload);
    }
    case "csv": {
      const table = parseCsv(text);
      return table ? { format: "csv", table, text } : { format: "text", text };
    }
    case "xml":
    case "html":
    case "markdown":
    case "text":
      return { format: kind, text };
    case "sheets":
    case "pdf":
    case "image":
    case "audio":
    case "video":
    case "binary":
      return { format: "text", text };
  }
}

const fileFormat = (kind: Kind | null): "pdf" | "image" | "audio" | "video" | "file" =>
  kind === "pdf" || kind === "image" || kind === "audio" || kind === "video" ? kind : "file";

export function detectResult(payload: ResultPayload): ResultShape {
  const declared = kindOfMime(payload.mime) ?? kindOfName(payload.name ?? payload.file?.name);
  if (payload.sheets && payload.sheets.length > 0)
    return { format: "sheets", sheets: payload.sheets };
  const { data, file } = payload;
  if (data === undefined) {
    if (!file) return { format: "empty" };
    return { format: fileFormat(declared ?? kindOfMime(file.mime) ?? kindOfName(file.name)), file };
  }
  if (typeof data === "string") {
    const kind = declared && declared !== "binary" ? declared : sniffText(data);
    if (kind === "text" && !declared) {
      const trimmed = data.trim();
      if (trimmed.length <= 64 && !trimmed.includes("\n") && scalarKind(trimmed) === "date")
        return { format: "scalar", value: trimmed, kind: "date" };
    }
    return shapeOfText(kind, data, payload);
  }
  return shapeOfValue(data, payload);
}

export function rawText(payload: ResultPayload): string {
  if (typeof payload.data === "string") return payload.data;
  if (payload.data !== undefined) return JSON.stringify(payload.data, null, 2);
  if (payload.sheets) return JSON.stringify(payload.sheets, null, 2);
  return payload.file ? `${payload.file.name} ${payload.file.url}` : "";
}

export function formatBytes(size: number, locale = "en-US"): string {
  const units = ["B", "KB", "MB", "GB"] as const;
  let value = size;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: unit === 0 ? 0 : 1 }).format(value)} ${units[unit]}`;
}
