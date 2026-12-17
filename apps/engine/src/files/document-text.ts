import {
  type BinaryFormat,
  detectBinaryFormat,
  PDF_PAGE_SEPARATOR,
  parseBinaryFile,
  renderBinaryParseResult,
} from "../docs-ingestion/index.ts";
import { isTextLike } from "./content-type.ts";
import type { FileRow } from "./resolver.ts";
import { storageKey } from "./resolver.ts";
import { openObjectStream } from "./service/shared.ts";

export const DOCUMENT_TEXT_MAX_BYTES = 32 * 1024 * 1024;

const CACHE_TTL_MS = 30 * 60_000;
const CACHE_MAX_ENTRIES = 8;

export type DocumentTextFormat = BinaryFormat | "text";

export interface DocumentText {
  format: DocumentTextFormat;
  text: string;
  page_starts: number[] | null;
}

export type DocumentTextResult =
  | { ok: true; value: DocumentText }
  | {
      ok: false;
      code: "file_too_large_for_text" | "file_not_text" | "file_no_text_layer" | "file_text_failed";
      message: string;
    };

interface CacheEntry {
  value: DocumentText;
  expires_at: number;
}

const cache = new Map<string, CacheEntry>();

function cacheKey(row: Pick<FileRow, "tenant_id" | "id" | "sha256">): string {
  return `${row.tenant_id}:${row.sha256 ?? row.id}`;
}

function remember(key: string, value: DocumentText): void {
  const now = Date.now();
  cache.delete(key);
  cache.set(key, { value, expires_at: now + CACHE_TTL_MS });
  for (const [entryKey, entry] of cache) if (entry.expires_at < now) cache.delete(entryKey);
  while (cache.size > CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

function recall(key: string): DocumentText | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (entry.expires_at < Date.now()) {
    cache.delete(key);
    return null;
  }
  return entry.value;
}

export function clearDocumentTextCache(): void {
  cache.clear();
}

async function readAll(row: FileRow): Promise<Buffer> {
  const stream = await openObjectStream(storageKey(row.storage_uri), null);
  return Buffer.from(await new Response(stream).arrayBuffer());
}

function pageStarts(text: string): number[] {
  const starts = [0];
  let index = text.indexOf(PDF_PAGE_SEPARATOR);
  while (index !== -1) {
    starts.push(index + PDF_PAGE_SEPARATOR.length);
    index = text.indexOf(PDF_PAGE_SEPARATOR, index + PDF_PAGE_SEPARATOR.length);
  }
  return starts;
}

export function hasPdfText(text: string): boolean {
  return text.split(PDF_PAGE_SEPARATOR).some((page) => page.trim().length > 0);
}

function megabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function documentTextTooLargeMessage(sizeBytes: number): string {
  return `The file is ${megabytes(sizeBytes)}; text extraction reads files up to ${megabytes(DOCUMENT_TEXT_MAX_BYTES)}. Call download_file with this file for a download link to the original, or split the document and store the parts.`;
}

export async function extractDocumentText(row: FileRow): Promise<DocumentTextResult> {
  if (row.size_bytes > DOCUMENT_TEXT_MAX_BYTES) {
    return {
      ok: false,
      code: "file_too_large_for_text",
      message: documentTextTooLargeMessage(row.size_bytes),
    };
  }
  const key = cacheKey(row);
  const cached = recall(key);
  if (cached) return { ok: true, value: cached };
  let bytes: Buffer;
  try {
    bytes = await readAll(row);
  } catch (err) {
    return {
      ok: false,
      code: "file_text_failed",
      message: `The stored file could not be read: ${err instanceof Error ? err.message : String(err)}. Try again; if it keeps failing, call download_file with this file for a download link to the original.`,
    };
  }
  const format = await detectBinaryFormat(bytes);
  let value: DocumentText;
  if (format) {
    try {
      const parsed = await parseBinaryFile(bytes, format);
      const text = renderBinaryParseResult(parsed);
      if (format === "pdf" && !hasPdfText(text)) {
        return {
          ok: false,
          code: "file_no_text_layer",
          message: `This PDF has no text layer: its pages are scanned images, so there is no text to read. Call download_file with this file for a download link to the original and read it as a document or with text recognition.`,
        };
      }
      value = { format, text, page_starts: format === "pdf" ? pageStarts(text) : null };
    } catch (err) {
      return {
        ok: false,
        code: "file_text_failed",
        message: `SubKit could not extract text from this ${format.toUpperCase()} file: ${err instanceof Error ? err.message : String(err)}. Call download_file with this file for a download link to the original.`,
      };
    }
  } else if (isTextLike(row.content_type) || !bytes.subarray(0, 8192).includes(0)) {
    value = { format: "text", text: bytes.toString("utf8"), page_starts: null };
  } else {
    return {
      ok: false,
      code: "file_not_text",
      message: `This ${row.content_type ?? "binary"} file has no readable text. Call download_file with this file for a download link to the original.`,
    };
  }
  remember(key, value);
  return { ok: true, value };
}
