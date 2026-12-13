export const EMBEDDED_BINARY_MIN_CHARS = 8 * 1024;

const BINARY_SNIFF_BYTES = 8192;
const MAX_WALK_DEPTH = 32;
const BASE64_CHARSET = /^[A-Za-z0-9+/_-]+={0,2}$/;
const LINE_BREAKS = /[\r\n]+/g;

const FILENAME_KEYS = ["filename", "fileName", "file_name", "name", "title"] as const;
const MIME_KEYS = ["mimeType", "mime_type", "contentType", "content_type", "mimetype"] as const;

export type BodyPath = ReadonlyArray<string | number>;

export interface EmbeddedBinary {
  path: BodyPath;
  bytes: Buffer;
  content_type: string;
  filename: string | null;
  encoded_chars: number;
}

interface Magic {
  bytes: readonly number[];
  content_type: string;
}

const MAGIC: readonly Magic[] = [
  { bytes: [0x25, 0x50, 0x44, 0x46], content_type: "application/pdf" },
  { bytes: [0x89, 0x50, 0x4e, 0x47], content_type: "image/png" },
  { bytes: [0xff, 0xd8, 0xff], content_type: "image/jpeg" },
  { bytes: [0x47, 0x49, 0x46, 0x38], content_type: "image/gif" },
  { bytes: [0x50, 0x4b, 0x03, 0x04], content_type: "application/zip" },
  { bytes: [0x1f, 0x8b], content_type: "application/gzip" },
  { bytes: [0xd0, 0xcf, 0x11, 0xe0], content_type: "application/x-ole-storage" },
];

const EXTENSION_BY_TYPE: Readonly<Record<string, string>> = {
  "application/pdf": ".pdf",
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/gif": ".gif",
  "application/zip": ".zip",
  "application/gzip": ".gz",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": ".pptx",
};

function startsWith(bytes: Uint8Array, magic: readonly number[]): boolean {
  if (bytes.byteLength < magic.length) return false;
  return magic.every((value, index) => bytes[index] === value);
}

function hasNulByte(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.byteLength, BINARY_SNIFF_BYTES);
  for (let i = 0; i < limit; i++) if (bytes[i] === 0) return true;
  return false;
}

export function sniffBinaryContentType(bytes: Uint8Array): string | null {
  for (const magic of MAGIC) if (startsWith(bytes, magic.bytes)) return magic.content_type;
  return hasNulByte(bytes) ? "application/octet-stream" : null;
}

export function decodeBase64Payload(value: string): Buffer | null {
  if (value.length < EMBEDDED_BINARY_MIN_CHARS) return null;
  const compact = value.replace(LINE_BREAKS, "");
  if (compact.length % 4 === 1 || !BASE64_CHARSET.test(compact)) return null;
  return Buffer.from(compact.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

function stringField(
  node: Record<string, unknown> | undefined,
  keys: readonly string[],
): string | null {
  if (!node) return null;
  for (const key of keys) {
    const value = node[key];
    if (typeof value === "string" && value.trim().length > 0) return value.trim();
  }
  return null;
}

function hintFrom(ancestors: readonly Record<string, unknown>[], keys: readonly string[]) {
  for (let i = ancestors.length - 1; i >= Math.max(0, ancestors.length - 2); i--) {
    const found = stringField(ancestors[i], keys);
    if (found) return found;
  }
  return null;
}

function resolveContentType(sniffed: string, hinted: string | null): string {
  const hint = hinted?.split(";")[0]?.trim().toLowerCase() ?? null;
  if (!hint) return sniffed;
  if (sniffed === "application/zip" || sniffed === "application/octet-stream") return hint;
  if (sniffed === "application/x-ole-storage") return hint;
  return sniffed;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function findEmbeddedBinaries(body: unknown): EmbeddedBinary[] {
  const found: EmbeddedBinary[] = [];
  const walk = (
    node: unknown,
    path: (string | number)[],
    ancestors: Record<string, unknown>[],
    depth: number,
  ): void => {
    if (typeof node === "string") {
      const bytes = decodeBase64Payload(node);
      if (!bytes) return;
      const sniffed = sniffBinaryContentType(bytes);
      if (!sniffed) return;
      found.push({
        path: [...path],
        bytes,
        content_type: resolveContentType(sniffed, hintFrom(ancestors, MIME_KEYS)),
        filename: hintFrom(ancestors, FILENAME_KEYS),
        encoded_chars: node.length,
      });
      return;
    }
    if (depth >= MAX_WALK_DEPTH) return;
    if (Array.isArray(node)) {
      node.forEach((child, index) => {
        walk(child, [...path, index], ancestors, depth + 1);
      });
      return;
    }
    if (!isRecord(node)) return;
    const nextAncestors = [...ancestors, node];
    for (const [key, child] of Object.entries(node)) {
      walk(child, [...path, key], nextAncestors, depth + 1);
    }
  };
  walk(body, [], [], 0);
  return found;
}

export function replaceAtPath(body: unknown, path: BodyPath, value: unknown): unknown {
  if (path.length === 0) return value;
  let node: unknown = body;
  for (const part of path.slice(0, -1)) {
    if (node === null || typeof node !== "object") return body;
    node = (node as Record<string | number, unknown>)[part];
  }
  const last = path[path.length - 1];
  if (node !== null && typeof node === "object" && last !== undefined) {
    (node as Record<string | number, unknown>)[last] = value;
  }
  return body;
}

function sanitizeFilename(raw: string): string | null {
  const base = raw.split(/[/\\]/).pop() ?? "";
  let cleaned = "";
  for (const char of base) {
    const code = char.codePointAt(0) ?? 0;
    if (code >= 0x20 && code !== 0x7f) cleaned += char;
  }
  cleaned = cleaned.trim();
  if (!cleaned || cleaned === "." || cleaned === "..") return null;
  return cleaned.slice(0, 255);
}

export function embeddedFilename(args: {
  hint: string | null;
  content_type: string;
  fallback_stem: string;
}): string {
  const extension = EXTENSION_BY_TYPE[args.content_type] ?? ".bin";
  const hinted = args.hint ? sanitizeFilename(args.hint) : null;
  if (hinted) return hinted.includes(".") ? hinted : `${hinted}${extension}`;
  return `${args.fallback_stem}${extension}`;
}
