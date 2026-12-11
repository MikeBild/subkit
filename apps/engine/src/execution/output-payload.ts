export const OUTPUT_SHEET_MAX_ROWS = 200;
export const OUTPUT_MAX_SHEETS = 32;
const SHEET_NAME_MAX = 100;
const FILE_NAME_MAX = 200;
const MIME_MAX = 120;

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export interface OutputSheet {
  name: string;
  rows: Array<Record<string, Json>>;
  truncated?: boolean;
}

export interface OutputFile {
  url: string;
  name: string;
  mime?: string;
  size?: number;
}

export interface OutputPayload {
  mime?: string;
  name?: string;
  data?: Json;
  sheets?: OutputSheet[];
  file?: OutputFile;
  truncated?: boolean;
}

export interface OutputFileRef {
  file_id: string;
  name: string;
  mime: string | null;
  size: number | null;
}

const EXTENSION_MIME: Readonly<Record<string, string>> = {
  json: "application/json",
  csv: "text/csv",
  tsv: "text/tab-separated-values",
  xml: "application/xml",
  html: "text/html",
  htm: "text/html",
  md: "text/markdown",
  markdown: "text/markdown",
  txt: "text/plain",
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  svg: "image/svg+xml",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  m4a: "audio/mp4",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  zip: "application/zip",
};

const SPREADSHEET_MIMES = new Set([
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
]);

export function mimeFromName(name: string): string | undefined {
  const dot = name.lastIndexOf(".");
  if (dot < 0 || dot === name.length - 1) return undefined;
  return EXTENSION_MIME[name.slice(dot + 1).toLowerCase()];
}

function baseMime(mime: string | null | undefined): string | undefined {
  const base = mime?.split(";")[0]?.trim().toLowerCase();
  return base && base.length <= MIME_MAX && base !== "application/octet-stream" ? base : undefined;
}

export function isSpreadsheetMime(mime: string | undefined): boolean {
  return mime !== undefined && SPREADSHEET_MIMES.has(mime);
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function envelopeRef(value: unknown): OutputFileRef | null {
  const env = record(value);
  const file = record(env?.file);
  const wire = file?.$file;
  if (!env || typeof wire !== "string" || !/^fid_[0-9a-f-]{36}$/.test(wire)) return null;
  const name = typeof env.filename === "string" && env.filename.length > 0 ? env.filename : wire;
  return {
    file_id: wire,
    name,
    mime: typeof env.content_type === "string" ? env.content_type : null,
    size:
      typeof env.size_bytes === "number" && Number.isInteger(env.size_bytes) && env.size_bytes >= 0
        ? env.size_bytes
        : null,
  };
}

export function findOutputFile(value: unknown): OutputFileRef | null {
  return envelopeRef(value) ?? envelopeRef(record(value)?.body);
}

export function outputDownloadPath(execution_id: string, file_id: string): string {
  return `/v1/executions/${encodeURIComponent(execution_id)}/outputs/${encodeURIComponent(file_id)}/download`;
}

function parsesAsJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

export function sniffTextMime(text: string): string {
  const trimmed = text.trim();
  if (/^[[{]/.test(trimmed) && parsesAsJson(trimmed)) return "application/json";
  if (/^<!doctype html|^<html[\s>]/i.test(trimmed)) return "text/html";
  if (/^<\?xml\s/i.test(trimmed) || /^<([A-Za-z_][\w.-]*)[^>]*>[\s\S]*<\/\1>$/.test(trimmed))
    return "application/xml";
  return "text/plain";
}

function cutName(name: string): string {
  return name.length > FILE_NAME_MAX ? name.slice(0, FILE_NAME_MAX) : name;
}

export function buildOutputPayload(
  value: unknown,
  ctx: { readonly execution_id: string },
): OutputPayload | null {
  if (value === null || value === undefined) return null;
  const ref = findOutputFile(value);
  if (ref) {
    const name = cutName(ref.name);
    const mime = baseMime(ref.mime) ?? mimeFromName(ref.name);
    return {
      ...(mime ? { mime } : {}),
      name,
      file: {
        url: outputDownloadPath(ctx.execution_id, ref.file_id),
        name,
        ...(mime ? { mime } : {}),
        ...(ref.size !== null ? { size: ref.size } : {}),
      },
    };
  }
  if (typeof value === "string") return { mime: sniffTextMime(value), data: value };
  return { mime: "application/json", data: toJson(value) };
}

export function toJson(value: unknown): Json {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "bigint") return value.toString();
  if (Array.isArray(value)) return value.map(toJson);
  if (typeof value === "object") {
    const out: { [key: string]: Json } = {};
    for (const [key, entry] of Object.entries(value)) out[key] = toJson(entry);
    return out;
  }
  return null;
}

export interface WorkbookSheetInput {
  readonly name: string;
  readonly rows: ReadonlyArray<Record<string, unknown>>;
  readonly truncated: boolean;
}

export function sheetsFromWorkbook(sheets: readonly WorkbookSheetInput[]): {
  sheets: OutputSheet[];
  truncated: boolean;
} {
  const kept = sheets.slice(0, OUTPUT_MAX_SHEETS).map((sheet) => {
    const rows = sheet.rows.slice(0, OUTPUT_SHEET_MAX_ROWS).map((row) => {
      const out: Record<string, Json> = {};
      for (const [key, cell] of Object.entries(row)) out[key] = toJson(cell);
      return out;
    });
    const cut = sheet.truncated || sheet.rows.length > OUTPUT_SHEET_MAX_ROWS;
    return {
      name: (sheet.name.trim() || "Sheet").slice(0, SHEET_NAME_MAX),
      rows,
      ...(cut ? { truncated: true } : {}),
    };
  });
  return { sheets: kept, truncated: sheets.length > OUTPUT_MAX_SHEETS };
}
