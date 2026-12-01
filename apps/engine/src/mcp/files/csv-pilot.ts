import { createHash } from "node:crypto";
import type { Db } from "../../db/index.ts";
import type { RemoteToolDescriptor } from "../client/manifest.ts";

export const MCP_FILES_EXTENSION = "io.modelcontextprotocol/files";
export const CSV_MIME_TYPE = "text/csv";
export const CSV_PILOT_MAX_BYTES = 5 * 1024 * 1024;

export interface CsvFileInput {
  id: string;
  name: string;
  mimeType: typeof CSV_MIME_TYPE;
  size: number;
  digest: string;
  data?: string;
}

export function localCsvFileId(value: unknown): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  return Object.keys(record).length === 1 && typeof record.$subkit_file_id === "string"
    ? record.$subkit_file_id
    : null;
}

export function isCsvFileSchema(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const marker = (value as Record<string, unknown>)["x-mcp-file"];
  if (!marker || typeof marker !== "object" || Array.isArray(marker)) return false;
  const accepted = (marker as Record<string, unknown>).mimeTypes;
  return Array.isArray(accepted) && accepted.length === 1 && accepted[0] === CSV_MIME_TYPE;
}

export function csvFileInput(p: {
  id: string;
  name: string;
  mimeType: string | null;
  bytes: Uint8Array;
}): CsvFileInput {
  if (p.mimeType?.split(";", 1)[0]?.toLowerCase() !== CSV_MIME_TYPE)
    throw new Error("files_pilot_csv_only");
  if (p.bytes.byteLength > CSV_PILOT_MAX_BYTES) throw new Error("files_pilot_csv_too_large");
  return {
    id: p.id,
    name: p.name,
    mimeType: CSV_MIME_TYPE,
    size: p.bytes.byteLength,
    digest: `sha256:${createHash("sha256").update(p.bytes).digest("hex")}`,
    data: Buffer.from(p.bytes).toString("base64"),
  };
}

export function parseInlineCsvInput(value: unknown): { name: string; bytes: Uint8Array } {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("invalid_csv_file_input");
  const input = value as Record<string, unknown>;
  if (typeof input.name !== "string" || !input.name.toLowerCase().endsWith(".csv"))
    throw new Error("csv_filename_required");
  if (input.mimeType !== CSV_MIME_TYPE || typeof input.data !== "string")
    throw new Error("csv_inline_data_required");
  if (
    !Number.isSafeInteger(input.size) ||
    typeof input.size !== "number" ||
    input.size < 0 ||
    input.size > CSV_PILOT_MAX_BYTES ||
    input.data.length !== 4 * Math.ceil(input.size / 3)
  )
    throw new Error("invalid_csv_size");
  const bytes = Buffer.from(input.data, "base64");
  if (bytes.toString("base64") !== input.data) throw new Error("invalid_csv_encoding");
  if (bytes.byteLength > CSV_PILOT_MAX_BYTES || input.size !== bytes.byteLength)
    throw new Error("invalid_csv_size");
  const digest = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
  if (input.digest !== digest) throw new Error("invalid_csv_digest");
  return { name: input.name, bytes };
}

async function readBounded(stream: AsyncIterable<Uint8Array>): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let total = 0;
  for await (const chunk of stream) {
    total += chunk.byteLength;
    if (total > CSV_PILOT_MAX_BYTES) throw new Error("files_pilot_csv_too_large");
    chunks.push(chunk);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export async function bindOutboundCsvFiles(p: {
  enabled: boolean;
  remoteFilesExtension: boolean;
  canReadFile: ((id: string) => Promise<boolean>) | undefined;
  db: Db;
  tenantId: string;
  tool: RemoteToolDescriptor;
  arguments: Record<string, unknown>;
}): Promise<Record<string, unknown>> {
  const properties = (p.tool.inputSchema.properties ?? {}) as Record<string, unknown>;
  const out = { ...p.arguments };
  for (const [key, value] of Object.entries(p.arguments)) {
    const localId = localCsvFileId(value);
    if (!localId) continue;
    if (!p.enabled) throw new Error("files_pilot_not_enabled_for_connector");
    if (!p.remoteFilesExtension) throw new Error("remote_files_extension_not_advertised");
    if (!isCsvFileSchema(properties[key]))
      throw new Error("remote_argument_not_declared_as_csv_file");
    if (!(await p.canReadFile?.(localId))) throw new Error("permission_denied:file:read");
    const { requireLiveFileForTenant, resolvedFromRow } = await import("../../files/index.ts");
    const row = await requireLiveFileForTenant(p.db, p.tenantId, localId);
    const bytes = await readBounded(await resolvedFromRow(row).openRead());
    out[key] = csvFileInput({
      id: row.id,
      name: row.filename,
      mimeType: row.content_type,
      bytes,
    });
  }
  return out;
}
