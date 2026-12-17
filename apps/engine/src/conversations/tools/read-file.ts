import { z } from "@hono/zod-openapi";
import {
  AuditAction,
  auditAwait,
  bucketSize,
  FileDownloadedMetadataSchema,
} from "../../audit/index.ts";
import {
  executionDataFileIds,
  extractDocumentText,
  type FileRow,
  requireLiveFileForTenant,
} from "../../files/public/stored-files.ts";
import { PACKAGE_CONTENT_TYPE } from "../../identity/index.ts";
import { auditActorFromToolContext } from "./audit-actor.ts";
import type { ConversationTool, ToolResult } from "./index.ts";

function fileHandleId(uuid: string): string {
  return `fid_${uuid}`;
}

const DEFAULT_LIMIT = 12_000;
const MAX_LIMIT = 24_000;
const FILE_REFERENCE = /^(fid_)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const ReadFileInput = z
  .object({
    file: z
      .string()
      .regex(FILE_REFERENCE, "file must be a file reference such as fid_<uuid>")
      .describe("The `$file` reference a tool returned, e.g. from call_connector `files[].$file`."),
    offset: z
      .number()
      .int()
      .nonnegative()
      .optional()
      .describe("Character offset to start at. Use the previous result's next_offset."),
    page: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe("PDF only: start at this page (1-based) instead of an offset."),
    limit: z
      .number()
      .int()
      .min(500)
      .max(MAX_LIMIT)
      .optional()
      .describe(`Characters to return, at most ${MAX_LIMIT}. Defaults to ${DEFAULT_LIMIT}.`),
  })
  .openapi("ReadFileToolInput");

function refused(code: string, message: string, next_best_actions: string[] = []): ToolResult {
  return {
    ok: false,
    error_code: code,
    message,
    next_best_actions,
    data: { error: { code, message }, next_best_actions },
  };
}

function pageAt(starts: readonly number[], offset: number): number {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if ((starts[mid] ?? 0) <= offset) low = mid;
    else high = mid - 1;
  }
  return low + 1;
}

function safeEnd(text: string, end: number): number {
  if (end >= text.length) return text.length;
  const code = text.charCodeAt(end - 1);
  return code >= 0xd800 && code <= 0xdbff ? end - 1 : end;
}

function fileHandle(row: FileRow) {
  return {
    $file: fileHandleId(row.id),
    filename: row.filename,
    content_type: row.content_type,
    size_bytes: row.size_bytes,
    sha256: row.sha256,
  };
}

export const readFileTool: ConversationTool = {
  name: "read_file",
  external_output: "file",
  description:
    "Read the text of a stored file in parts: PDFs, Word, PowerPoint and Excel documents, and text files. Pass the `$file` reference another tool returned (for example call_connector `files[].$file`). Returns up to `limit` characters from `offset` (or from a PDF `page`) and a `next_offset`; call again with it until next_offset is null.",
  use_case:
    "Reach for this when a tool result holds a file handle instead of the content — an email attachment, a downloaded PDF, a document a workflow produced — and you need its text.",
  important_notes: [
    "Large documents are read in parts. Keep calling with next_offset until it is null; do not ask the user to upload the file again.",
    "For a PDF, `page` jumps to a page and `page`/`total_pages` tell you where you are.",
    "Images and other files without text return file_not_text with a download path; a PDF made only of scanned pages returns file_no_text_layer.",
    "From an MCP client or with an API key, read_file follows Egress. When it returns needs_confirm, show the user the approval link and wait; do not try other tools to get the content.",
  ],
  inputSchema: ReadFileInput,
  category: "tenant_read",
  permission: { action: "file:read", resourceType: "file" },
  async execute(ctx, rawArgs): Promise<ToolResult> {
    const parsed = ReadFileInput.safeParse(rawArgs);
    if (!parsed.success)
      return refused(
        "invalid_input",
        parsed.error.issues
          .map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`)
          .join("; "),
      );
    const args = parsed.data;
    const fileId = args.file.startsWith("fid_") ? args.file : fileHandleId(args.file);
    let row: FileRow;
    try {
      row = await requireLiveFileForTenant(ctx.db, ctx.tenant_id, fileId);
    } catch {
      return refused(
        "file_not_found",
        "No stored file has this reference in this workspace. Use the `$file` value from the tool result that returned the file.",
      );
    }
    if (
      row.content_type === PACKAGE_CONTENT_TYPE ||
      (await executionDataFileIds(ctx.db, ctx.tenant_id, [row.id])).has(row.id)
    )
      return refused(
        "file_not_found",
        "No stored file has this reference in this workspace. Use the `$file` value from the tool result that returned the file.",
      );
    if (row.status === "failed")
      return refused(
        "file_blocked",
        "The malware scan flagged this file, so SubKit does not read it. Ask an admin to review it in Files.",
      );
    if (row.status !== "ready")
      return refused(
        "file_not_ready",
        `The file is still being checked (status ${row.status}). Call read_file again in a few seconds.`,
        ["read_file"],
      );

    const extracted = await extractDocumentText(row, fileId);
    if (!extracted.ok) return refused(extracted.code, extracted.message);
    const { text, format, page_starts } = extracted.value;

    let offset = args.offset ?? 0;
    if (args.page !== undefined) {
      if (!page_starts)
        return refused(
          "invalid_input",
          "page applies to PDF files only. Use offset and next_offset for this file.",
          ["read_file"],
        );
      if (args.page > page_starts.length)
        return refused(
          "page_out_of_range",
          `The PDF has ${page_starts.length} pages. Pick a page from 1 to ${page_starts.length}.`,
          ["read_file"],
        );
      offset = page_starts[args.page - 1] ?? 0;
    }
    if (offset > text.length)
      return refused(
        "offset_out_of_range",
        `The text has ${text.length} characters. Start at offset 0 or use the last next_offset.`,
        ["read_file"],
      );
    const end = safeEnd(text, Math.min(text.length, offset + (args.limit ?? DEFAULT_LIMIT)));
    await auditAwait(
      {
        tenant_id: ctx.tenant_id,
        ...auditActorFromToolContext(ctx),
        action: AuditAction.FILE_DOWNLOADED,
        resource_type: "file",
        resource_id: row.id,
        result: "success",
        metadata: FileDownloadedMetadataSchema.parse({
          file_id: row.id,
          content_type: row.content_type,
          size_bytes_bucket: bucketSize(row.size_bytes),
          range: offset > 0 || end < text.length,
        }),
      },
      ctx.db,
    );
    const next_offset = end < text.length ? end : null;
    return {
      ok: true,
      data: {
        file: fileHandle(row),
        format,
        text: text.slice(offset, end),
        offset,
        total_chars: text.length,
        next_offset,
        ...(page_starts
          ? {
              page: pageAt(page_starts, offset),
              total_pages: page_starts.length,
            }
          : {}),
        ...(next_offset !== null ? { next_best_actions: ["read_file"] } : {}),
      },
    };
  },
};
