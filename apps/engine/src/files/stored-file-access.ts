import type { Db } from "../db/index.ts";
import { PACKAGE_CONTENT_TYPE } from "../identity/index.ts";
import { executionDataFileIds } from "./model-context.ts";
import { type FileRow, requireLiveFileForTenant } from "./resolver.ts";

export type StoredFileAccess =
  | { ok: true; row: FileRow }
  | {
      ok: false;
      code: "file_not_found" | "file_blocked" | "file_not_ready";
      message: string;
      status?: FileRow["status"];
    };

const NOT_FOUND =
  "No stored file has this reference in this workspace. Use the `$file` value from the tool result that returned the file.";

export async function storedFileForRead(
  db: Db,
  tenantId: string,
  reference: string,
): Promise<StoredFileAccess> {
  let row: FileRow;
  try {
    row = await requireLiveFileForTenant(db, tenantId, reference);
  } catch {
    return { ok: false, code: "file_not_found", message: NOT_FOUND };
  }
  if (
    row.content_type === PACKAGE_CONTENT_TYPE ||
    (await executionDataFileIds(db, tenantId, [row.id])).has(row.id)
  )
    return { ok: false, code: "file_not_found", message: NOT_FOUND };
  if (row.status === "failed")
    return {
      ok: false,
      code: "file_blocked",
      status: row.status,
      message:
        "The malware scan flagged this file, so SubKit does not hand it out. Ask an admin to review it in Files.",
    };
  if (row.status !== "ready")
    return {
      ok: false,
      code: "file_not_ready",
      status: row.status,
      message: `The file is still being checked (status ${row.status}). Try again in a few seconds.`,
    };
  return { ok: true, row };
}
