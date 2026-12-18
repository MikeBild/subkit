import { z } from "@hono/zod-openapi";
import { AuditAction, auditAwait } from "../../audit/index.ts";
import {
  FILE_DOWNLOAD_LINK_TTL_SECONDS,
  fileDownloadUrl,
  mintFileDownloadToken,
  storedFileForRead,
} from "../../files/public/stored-files.ts";
import type { ConversationTool, ToolResult } from "./index.ts";

const FILE_REFERENCE = /^(fid_)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const DownloadFileInput = z
  .object({
    file: z
      .string()
      .regex(FILE_REFERENCE, "file must be a file reference such as fid_<uuid>")
      .describe("The `$file` reference a tool returned, e.g. from call_connector `files[].$file`."),
  })
  .openapi("DownloadFileToolInput");

function refused(code: string, message: string, next_best_actions: string[] = []): ToolResult {
  return {
    ok: false,
    error_code: code,
    message,
    next_best_actions,
    data: { error: { code, message }, next_best_actions },
  };
}

export const downloadFileTool: ConversationTool = {
  name: "download_file",
  external_output: "file",
  description:
    "Get a short-lived download link for the original bytes of a stored file: an email attachment, a scanned PDF, an image. Pass the `$file` reference another tool returned (for example call_connector `files[].$file`). The link works without signing in and expires after 10 minutes.",
  use_case:
    "Reach for this when read_file cannot give you the content (file_not_text, file_no_text_layer, a file too large to read) or when the user wants the original file.",
  important_notes: [
    "Prefer read_file when you only need the text; use download_file for the original file.",
    "Hand the link to the user or fetch it once; do not post it anywhere else. It expires after 10 minutes, so ask for a new one instead of reusing an old link.",
    "From an MCP client or with an API key, download_file follows Egress. When it returns needs_confirm, show the user the approval link and wait.",
  ],
  inputSchema: DownloadFileInput,
  category: "tenant_read",
  permission: { action: "file:read", resourceType: "file" },
  async execute(ctx, rawArgs): Promise<ToolResult> {
    const parsed = DownloadFileInput.safeParse(rawArgs);
    if (!parsed.success)
      return refused(
        "invalid_input",
        parsed.error.issues
          .map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`)
          .join("; "),
      );
    const principal = ctx.principal;
    if (!principal)
      return refused(
        "download_link_unavailable",
        "A download link needs a signed-in person or system account. Open the file in Files instead.",
      );
    const access = await storedFileForRead(ctx.db, ctx.tenant_id, parsed.data.file);
    if (!access.ok)
      return refused(
        access.code,
        access.message,
        access.code === "file_not_ready" ? ["download_file"] : [],
      );
    const row = access.row;
    const minted = mintFileDownloadToken({
      tenant_id: ctx.tenant_id,
      file_id: row.id,
      version: row.version,
      sha256: row.sha256,
      principal_kind: principal.kind,
      principal_id: principal.id,
      ...(principal.api_key_id ? { api_key_id: principal.api_key_id } : {}),
    });
    const url = fileDownloadUrl(minted.token);
    if (!url)
      return refused(
        "download_link_unavailable",
        "SubKit has no public address configured, so it cannot build a download link. An admin sets it under Settings as the public address (server.public_base_url).",
      );
    await auditAwait(
      {
        tenant_id: ctx.tenant_id,
        actor_type: principal.kind,
        actor_id: principal.id,
        action: AuditAction.FILE_DOWNLOAD_LINK_CREATED,
        resource_type: "file",
        resource_id: row.id,
        result: "success",
        metadata: {
          file_id: row.id,
          link_id: minted.link_id,
          version: row.version,
          expires_at: minted.expires_at.toISOString(),
        },
      },
      ctx.db,
    );
    return {
      ok: true,
      data: {
        file: {
          $file: `fid_${row.id}`,
          filename: row.filename,
          content_type: row.content_type,
          size_bytes: row.size_bytes,
          sha256: row.sha256,
        },
        download_url: url,
        expires_at: minted.expires_at.toISOString(),
        expires_in_seconds: FILE_DOWNLOAD_LINK_TTL_SECONDS,
      },
    };
  },
};
