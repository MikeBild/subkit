import {
  AuditAction,
  auditAwait,
  bucketSize,
  FileDownloadedMetadataSchema,
} from "../audit/index.ts";
import type { Db } from "../db/index.ts";
import { linkActorStillActive } from "../identity/index.ts";
import { storedContentHeaders } from "./content-type.ts";
import { verifyFileDownloadToken } from "./download-link.ts";
import { storageKey } from "./resolver.ts";
import { openObjectStream } from "./service/shared.ts";
import { storedFileForRead } from "./stored-file-access.ts";

export type FileDownloadRedemption =
  | {
      ok: true;
      body: ReadableStream<Uint8Array>;
      headers: Record<string, string>;
    }
  | {
      ok: false;
      status: 403 | 404 | 410;
      code: "link_invalid" | "link_expired" | "link_stale" | "file_unavailable";
      message: string;
    };

function asAttachment(headers: Record<string, string>): Record<string, string> {
  const disposition = headers["content-disposition"] ?? "attachment";
  return { ...headers, "content-disposition": disposition.replace(/^inline/, "attachment") };
}

export async function redeemFileDownloadLink(
  db: Db,
  token: string | undefined,
  now: Date = new Date(),
): Promise<FileDownloadRedemption> {
  const check = verifyFileDownloadToken(token, now);
  if (!check.ok)
    return check.code === "link_expired"
      ? {
          ok: false,
          status: 410,
          code: "link_expired",
          message: "This download link has expired. Ask for a new link with download_file.",
        }
      : {
          ok: false,
          status: 403,
          code: "link_invalid",
          message: "This download link is not valid.",
        };
  const claims = check.claims;
  if (!(await linkActorStillActive(db, claims, now)))
    return {
      ok: false,
      status: 403,
      code: "link_invalid",
      message: "The account that created this link no longer has access.",
    };
  const access = await storedFileForRead(db, claims.tenant_id, claims.file_id);
  if (!access.ok)
    return {
      ok: false,
      status: 404,
      code: "file_unavailable",
      message: "This file is no longer available.",
    };
  const row = access.row;
  if (row.version !== claims.version || row.sha256 !== claims.sha256)
    return {
      ok: false,
      status: 410,
      code: "link_stale",
      message: "The file changed after this link was created. Ask for a new link.",
    };
  await auditAwait(
    {
      tenant_id: claims.tenant_id,
      actor_type: claims.principal_kind,
      actor_id: claims.principal_id,
      action: AuditAction.FILE_DOWNLOADED,
      resource_type: "file",
      resource_id: row.id,
      result: "success",
      metadata: FileDownloadedMetadataSchema.parse({
        file_id: row.id,
        content_type: row.content_type,
        size_bytes_bucket: bucketSize(row.size_bytes),
        range: false,
        version: row.version,
        request_source: "api",
        link_id: claims.link_id,
      }),
    },
    db,
  );
  return {
    ok: true,
    body: await openObjectStream(storageKey(row.storage_uri), null),
    headers: {
      ...asAttachment(storedContentHeaders(row.content_type, row.filename)),
      "content-length": String(row.size_bytes),
    },
  };
}
