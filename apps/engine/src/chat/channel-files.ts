import { MAX_INLINE_BYTES } from "@shared/files-constants.ts";
import { isRejection, type LinkScope, storeConversationAttachment } from "../api/index.ts";
import type { TurnEvent } from "../conversations/public/authoring.ts";
import {
  findExecutionOutputFile,
  findOutputFile,
  findVisibleExecutionRow,
  isSensitivePayload,
  type OutputFileRef,
} from "../execution/index.ts";
import { downloadFile } from "../files/index.ts";
import { errorFields, logger } from "../logging/index.ts";
import { supports } from "./adapters/chat-sdk/features.ts";
import type { ChannelGateway, ChannelTarget } from "./gateway.ts";
import type { ChannelNotices } from "./i18n/channel-notices.ts";
import type { ChatFile } from "./types.ts";

const MAX_MB = Math.floor(MAX_INLINE_BYTES / (1024 * 1024));

export interface ChannelFileScope {
  readonly gateway: ChannelGateway;
  readonly link: LinkScope;
  readonly notices: ChannelNotices;
  readonly notify: (text: string) => Promise<unknown>;
}

export interface DownloadedFile {
  readonly name: string;
  readonly mime_type?: string | undefined;
  readonly bytes: Uint8Array;
}

async function failed(scope: ChannelFileScope, name: string, error: unknown): Promise<null> {
  logger.warn({
    module: "chat",
    action: "inbound.file_failed",
    msg: "a channel attachment could not be stored",
    platform: scope.gateway.platform,
    tenant_id: scope.link.tenant_id,
    ...errorFields(error),
  });
  await scope.notify(scope.notices.fileFailed(name));
  return null;
}

async function downloadOne(
  scope: ChannelFileScope,
  file: ChatFile,
): Promise<DownloadedFile | null> {
  const { gateway, notices, notify } = scope;
  const tooLarge = async () => {
    await notify(notices.fileTooLarge(file.name, MAX_MB));
    return null;
  };
  if (file.size !== undefined && file.size > MAX_INLINE_BYTES) return tooLarge();
  if (!gateway.download)
    return failed(scope, file.name, new Error(`${gateway.platform} cannot download files`));
  try {
    const bytes = await gateway.download(file);
    if (bytes.byteLength > MAX_INLINE_BYTES) return tooLarge();
    return { name: file.name, mime_type: file.mime_type, bytes };
  } catch (error) {
    return failed(scope, file.name, error);
  }
}

export async function downloadChannelFiles(
  scope: ChannelFileScope,
  files: readonly ChatFile[],
): Promise<DownloadedFile[]> {
  const downloaded: DownloadedFile[] = [];
  for (const file of files) {
    const one = await downloadOne(scope, file);
    if (one) downloaded.push(one);
  }
  return downloaded;
}

export async function attachChannelFiles(
  scope: ChannelFileScope,
  conversation_id: string,
  files: readonly DownloadedFile[],
): Promise<string[]> {
  const references: string[] = [];
  for (const file of files) {
    const attached = await storeConversationAttachment(scope.link, conversation_id, {
      filename: file.name,
      content_type: file.mime_type,
      content_base64: Buffer.from(file.bytes).toString("base64"),
    }).catch((error: unknown) => failed(scope, file.name, error));
    if (attached === null) continue;
    if (isRejection(attached)) {
      await scope.notify(
        attached.status === 413
          ? scope.notices.fileTooLarge(file.name, MAX_MB)
          : scope.notices.fileFailed(file.name),
      );
      continue;
    }
    if (attached.reference) references.push(attached.reference);
  }
  return references;
}

export function withFileReferences(prompt: string, references: readonly string[]): string {
  return [prompt, ...references].filter((part) => part.length > 0).join("\n");
}

export interface ResultFile {
  readonly execution_id: string;
  readonly ref: OutputFileRef;
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function resultFiles(outcome: { readonly events: readonly TurnEvent[] }): ResultFile[] {
  const found = new Map<string, ResultFile>();
  for (const event of outcome.events) {
    if (event.type !== "tool_result") continue;
    const output = record(event.output);
    const execution_id = output?.execution_id;
    if (typeof execution_id !== "string") continue;
    const ref = findOutputFile(output?.output);
    if (ref) found.set(`${execution_id}:${ref.file_id}`, { execution_id, ref });
  }
  return [...found.values()];
}

async function bytesOf(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function postResultFiles(
  scope: Omit<ChannelFileScope, "notify">,
  target: ChannelTarget,
  files: readonly ResultFile[],
  send: (text: string) => Promise<unknown>,
  link: string | undefined,
): Promise<void> {
  const { gateway, notices } = scope;
  for (const { execution_id, ref } of files) {
    const execution = await findVisibleExecutionRow(
      scope.link.db,
      scope.link.principal,
      execution_id,
    );
    if (!execution || isSensitivePayload(execution.input)) continue;
    const row = await findExecutionOutputFile(
      scope.link.db,
      scope.link.tenant_id,
      execution_id,
      ref.file_id,
    );
    if (!row) continue;
    const uploadable =
      gateway.postFiles &&
      supports(gateway.features, "fileUploads") &&
      row.size_bytes <= MAX_INLINE_BYTES;
    if (uploadable && gateway.postFiles) {
      const stream = await downloadFile(
        scope.link.db,
        { principal: scope.link.principal, request_source: "chat" },
        row,
        null,
      );
      await gateway.postFiles(
        target,
        [
          {
            filename: row.filename,
            content_type: row.content_type ?? undefined,
            bytes: await bytesOf(stream),
          },
        ],
        notices.resultFile(row.filename),
      );
      continue;
    }
    await send(
      link ? notices.resultFileLink(row.filename, link) : notices.resultFile(row.filename),
    );
  }
}
