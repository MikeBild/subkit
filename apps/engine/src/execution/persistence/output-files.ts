import { and, eq } from "drizzle-orm";
import { type Db, fileLinks } from "../../db/index.ts";
import type { FileRow } from "../../files/index.ts";
import { errorFields, logger } from "../../logging/index.ts";
import {
  buildOutputPayload,
  findOutputFile,
  isSpreadsheetMime,
  OUTPUT_MAX_SHEETS,
  OUTPUT_SHEET_MAX_ROWS,
  type OutputPayload,
  sheetsFromWorkbook,
} from "../output-payload.ts";

const SHEET_PARSE_MAX_BYTES = 10 * 1024 * 1024;

export async function findExecutionOutputFile(
  db: Db,
  tenant_id: string,
  execution_id: string,
  wire_file_id: string,
): Promise<FileRow | null> {
  const file_id = wire_file_id.startsWith("fid_") ? wire_file_id.slice(4) : null;
  if (!file_id || !/^[0-9a-f-]{36}$/.test(file_id)) return null;
  const [link] = await db
    .select({ id: fileLinks.id })
    .from(fileLinks)
    .where(
      and(
        eq(fileLinks.tenant_id, tenant_id),
        eq(fileLinks.file_id, file_id),
        eq(fileLinks.resource_type, "workflow_run"),
        eq(fileLinks.resource_id, execution_id),
        eq(fileLinks.role, "output"),
      ),
    )
    .limit(1);
  if (!link) return null;
  const { findDownloadableFile } = await import("../../files/index.ts");
  return findDownloadableFile(db, tenant_id, file_id);
}

async function readBytes(row: FileRow): Promise<Buffer> {
  const { openObjectStream, storageKey } = await import("../../files/index.ts");
  const stream = await openObjectStream(storageKey(row.storage_uri), null);
  const chunks: Uint8Array[] = [];
  for await (const chunk of stream) chunks.push(chunk);
  return Buffer.concat(chunks);
}

async function withSheets(
  db: Db,
  tenant_id: string,
  execution_id: string,
  payload: OutputPayload,
  wire_file_id: string,
): Promise<OutputPayload> {
  const row = await findExecutionOutputFile(db, tenant_id, execution_id, wire_file_id);
  if (!row || row.size_bytes > SHEET_PARSE_MAX_BYTES) return payload;
  try {
    const { parseXlsxSheets } = await import("../../docs-ingestion/index.ts");
    const parsed = parseXlsxSheets(await readBytes(row), {
      max_rows: OUTPUT_SHEET_MAX_ROWS,
      max_sheets: OUTPUT_MAX_SHEETS,
    });
    const { sheets, truncated } = sheetsFromWorkbook(parsed);
    return { ...payload, sheets, ...(truncated ? { truncated: true } : {}) };
  } catch (err) {
    logger.warn({
      module: "execution",
      action: "output_payload.sheets_failed",
      tenant_id,
      execution_id,
      msg: "spreadsheet output could not be parsed into sheets",
      ...errorFields(err),
    });
    return payload;
  }
}

export async function executionOutputPayload(
  db: Db,
  tenant_id: string,
  execution_id: string,
  value: unknown,
): Promise<OutputPayload | null> {
  const payload = buildOutputPayload(value, { execution_id });
  const ref = findOutputFile(value);
  if (!payload || !ref || !isSpreadsheetMime(payload.mime)) return payload;
  return withSheets(db, tenant_id, execution_id, payload, ref.file_id);
}
