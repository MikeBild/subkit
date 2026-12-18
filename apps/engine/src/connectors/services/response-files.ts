import {
  AuditAction,
  type AuditActorType,
  auditAwait,
  bucketSize,
  FileCreatedMetadataSchema,
  FileRenamedMetadataSchema,
} from "../../audit/index.ts";
import type { Db } from "../../db/index.ts";
import {
  linkStoredFile,
  persistInlineUpload,
  recordFilesDedupSeen,
  replaceStoredFileName,
} from "../../files/public/stored-files.ts";
import { getContext, logger } from "../../logging/index.ts";
import {
  embeddedFilename,
  findEmbeddedBinaries,
  replaceAtPath,
  sniffBinaryContentType,
} from "../core/embedded-binary.ts";
import { filenameFromResponse } from "../drivers/file-promotion.ts";
import type { ConnectorView } from "../types.ts";

function fileHandleId(uuid: string): string {
  return `fid_${uuid}`;
}

export const READ_FILE_TOOL = "read_file";

export interface StoredResponseFile {
  $file: string;
  filename: string;
  content_type: string;
  size_bytes: number;
  sha256: string;
  path: Array<string | number>;
  read_with: typeof READ_FILE_TOOL;
}

export interface UnstoredResponseFile {
  error: { code: "file_not_stored"; message: string };
  filename: string;
  content_type: string;
  size_bytes: number;
  path: Array<string | number>;
}

export interface BinaryContentSummary {
  path: Array<string | number>;
  content_type: string;
  size_bytes: number;
  filename: string;
}

export interface ResponseFileOutcome {
  body: unknown;
  files: StoredResponseFile[];
  failed: UnstoredResponseFile[];
}

interface Candidate {
  path: Array<string | number>;
  bytes: Buffer;
  content_type: string;
  filename: string;
}

function isFallbackName(filename: string, slug: string): boolean {
  if (!filename.startsWith(`${slug}-`)) return false;
  return /^(file(-\d+)?|response)\.[a-z0-9]+$/.test(filename.slice(slug.length + 1));
}

function namedByDisposition(contentDisposition: string | undefined): boolean {
  return /filename\*?\s*=/i.test(contentDisposition ?? "");
}

function rawCandidate(args: {
  connector: Pick<ConnectorView, "slug">;
  url: string;
  headers: Record<string, string>;
  body_raw: Buffer;
  filename?: string | undefined;
}): Candidate {
  const header = args.headers["content-type"]?.split(";")[0]?.trim().toLowerCase() || null;
  const content_type =
    header && header !== "application/octet-stream"
      ? header
      : (sniffBinaryContentType(args.body_raw) ?? header ?? "application/octet-stream");
  return {
    path: [],
    bytes: args.body_raw,
    content_type,
    filename:
      args.filename && !namedByDisposition(args.headers["content-disposition"])
        ? embeddedFilename({
            hint: args.filename,
            content_type,
            fallback_stem: `${args.connector.slug}-response`,
          })
        : filenameFromResponse({
            content_disposition: args.headers["content-disposition"] ?? null,
            url: args.url,
            content_type,
            step_id: args.connector.slug,
          }),
  };
}

function candidatesOf(args: {
  connector: Pick<ConnectorView, "slug">;
  url: string;
  headers: Record<string, string>;
  body: unknown;
  body_raw?: Buffer | undefined;
  filename?: string | undefined;
}): Candidate[] {
  if (args.body_raw !== undefined) {
    return [
      rawCandidate({
        connector: args.connector,
        url: args.url,
        headers: args.headers,
        body_raw: args.body_raw,
        filename: args.filename,
      }),
    ];
  }
  return findEmbeddedBinaries(args.body).map((entry, index) => ({
    path: [...entry.path],
    bytes: entry.bytes,
    content_type: entry.content_type,
    filename: embeddedFilename({
      hint: entry.filename ?? (index === 0 ? (args.filename ?? null) : null),
      content_type: entry.content_type,
      fallback_stem:
        index === 0 ? `${args.connector.slug}-file` : `${args.connector.slug}-file-${index + 1}`,
    }),
  }));
}

export function describeBinaryContent(args: {
  connector: Pick<ConnectorView, "slug">;
  url: string;
  headers: Record<string, string>;
  body: unknown;
  body_raw?: Buffer | undefined;
  filename?: string | undefined;
}): BinaryContentSummary[] {
  return candidatesOf(args).map((candidate) => ({
    path: candidate.path,
    content_type: candidate.content_type,
    size_bytes: candidate.bytes.byteLength,
    filename: candidate.filename,
  }));
}

function placeholderFor(summary: BinaryContentSummary): Record<string, unknown> {
  return {
    binary: true,
    content_type: summary.content_type,
    size_bytes: summary.size_bytes,
    filename: summary.filename,
  };
}

export function bodyWithBinaryPlaceholders(
  body: unknown,
  summaries: readonly BinaryContentSummary[],
): unknown {
  let next = body;
  for (const summary of summaries) {
    next = replaceAtPath(next, summary.path, placeholderFor(summary));
  }
  return next;
}

async function persistCandidate(
  db: Db,
  args: {
    tenant_id: string;
    actor_id: string | null;
    actor_type: AuditActorType;
    connector: Pick<ConnectorView, "id" | "slug">;
  },
  candidate: Candidate,
): Promise<StoredResponseFile> {
  const persisted = await persistInlineUpload(db, {
    tenant_id: args.tenant_id,
    actor_id: args.actor_id,
    filename: candidate.filename,
    content_type: candidate.content_type,
    bytes: candidate.bytes,
  });
  const { dedup } = persisted;
  let row = persisted.row;
  const request_source = getContext().request_source ?? "tool-chain";
  if (dedup) {
    await recordFilesDedupSeen(db, args.tenant_id);
    if (
      row.filename !== candidate.filename &&
      isFallbackName(row.filename, args.connector.slug) &&
      !isFallbackName(candidate.filename, args.connector.slug)
    ) {
      const renamed = await replaceStoredFileName(db, {
        tenant_id: args.tenant_id,
        file_id: row.id,
        from: row.filename,
        to: candidate.filename,
      });
      if (renamed) {
        row = renamed;
        await auditAwait(
          {
            tenant_id: args.tenant_id,
            actor_type: args.actor_type,
            actor_id: args.actor_id,
            action: AuditAction.FILE_RENAMED,
            resource_type: "file",
            resource_id: row.id,
            result: "success",
            metadata: FileRenamedMetadataSchema.parse({ file_id: row.id }),
          },
          db,
        );
      }
    }
  } else {
    await auditAwait(
      {
        tenant_id: args.tenant_id,
        actor_type: args.actor_type,
        actor_id: args.actor_id,
        action: AuditAction.FILE_CREATED,
        resource_type: "file",
        resource_id: row.id,
        result: "success",
        metadata: FileCreatedMetadataSchema.parse({
          file_id: row.id,
          size_bytes_bucket: bucketSize(row.size_bytes),
          content_type: row.content_type,
          filename: row.filename.slice(0, 255),
          sha256_prefix: row.sha256?.slice(0, 16),
          dedup: false,
          source: "connector_response",
        }),
      },
      db,
    );
  }
  await linkStoredFile(
    db,
    {
      tenant_id: args.tenant_id,
      file_id: row.id,
      resource_type: "connector",
      resource_id: args.connector.id,
      slug: null,
      role: "call_output",
    },
    {
      actor_type: args.actor_type,
      actor_id: args.actor_id,
      request_source,
      source: "connector_response",
      allowed_statuses: ["pending", "uploading", "scanning", "ready", "failed", "expired"],
    },
  );
  return {
    $file: fileHandleId(row.id),
    filename: row.filename,
    content_type: row.content_type ?? candidate.content_type,
    size_bytes: row.size_bytes,
    sha256: row.sha256 ?? "",
    path: candidate.path,
    read_with: READ_FILE_TOOL,
  };
}

export async function storeConnectorResponseFiles(args: {
  db: Db;
  tenant_id: string;
  actor_id: string | null;
  actor_type: AuditActorType;
  connector: Pick<ConnectorView, "id" | "slug">;
  url: string;
  headers: Record<string, string>;
  body: unknown;
  body_raw?: Buffer | undefined;
  filename?: string | undefined;
}): Promise<ResponseFileOutcome> {
  const candidates = candidatesOf(args);
  let body = args.body_raw !== undefined ? null : args.body;
  const files: StoredResponseFile[] = [];
  const failed: UnstoredResponseFile[] = [];
  for (const candidate of candidates) {
    try {
      const stored = await persistCandidate(args.db, args, candidate);
      files.push(stored);
      const { path: _path, ...handle } = stored;
      body = replaceAtPath(body, candidate.path, handle);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.warn({
        module: "connector_service",
        action: "call_connector.file_store_failed",
        tenant_id: args.tenant_id,
        connector_id: args.connector.id,
        size_bytes: candidate.bytes.byteLength,
        content_type: candidate.content_type,
        error: message,
      });
      const unstored: UnstoredResponseFile = {
        error: {
          code: "file_not_stored",
          message: `The ${candidate.content_type} file (${candidate.bytes.byteLength} bytes) could not be stored: ${message}. Free file storage or ask an admin to raise the file quota, then repeat the call.`,
        },
        filename: candidate.filename,
        content_type: candidate.content_type,
        size_bytes: candidate.bytes.byteLength,
        path: candidate.path,
      };
      failed.push(unstored);
      const { path: _path, ...placeholder } = unstored;
      body = replaceAtPath(body, candidate.path, placeholder);
    }
  }
  if (files.length > 0) {
    logger.info({
      module: "connector_service",
      action: "call_connector.files_stored",
      tenant_id: args.tenant_id,
      connector_id: args.connector.id,
      file_count: files.length,
      size_bytes: files.reduce((total, file) => total + file.size_bytes, 0),
    });
  }
  return { body, files, failed };
}
