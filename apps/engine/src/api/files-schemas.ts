import { z } from "@hono/zod-openapi";
import { FILE_LINK_RESOURCE_TYPES } from "@shared/files-constants.ts";
import {
  AcceptDescriptionSchema,
  CatalogGroupBySchema,
  CatalogSourceSchema,
  CategoryFilterSchema,
  CategorySchema,
  DescriptionSchema,
  descriptionAcceptanceValid,
} from "./catalog-metadata.ts";

export const FileIdSchema = z
  .string()
  .regex(/^fid_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
  .openapi("FileId");

export function parseFileId(wire: string): string | null {
  if (!wire.startsWith("fid_")) return null;
  return wire.slice("fid_".length);
}

export function parseFileIdOrThrow(wire: string): string {
  const uuid = parseFileId(wire);
  if (uuid === null) {
    throw new Error(`invalid file id (missing fid_ prefix): ${wire}`);
  }
  return uuid;
}

export function toFileId(uuid: string): string {
  return `fid_${uuid}`;
}

export const FileByteRangeSchema = z
  .object({
    start: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    length: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  })
  .strict()
  .refine((range) => Number.isSafeInteger(range.start + range.length), {
    message: "file range exceeds the supported size",
  })
  .openapi("FileByteRange");

export const FileRefSchema = z
  .object({ $file: FileIdSchema, $range: FileByteRangeSchema.optional() })
  .openapi("FileRef");

const FileStatusSchema = z
  .enum(["pending", "uploading", "scanning", "ready", "failed", "expired"])
  .openapi("FileStatus");

export const FileSchema = z
  .object({
    id: FileIdSchema,
    status: FileStatusSchema,
    filename: z.string(),
    content_type: z.string().nullable(),
    size_bytes: z.number().int().nonnegative(),
    sha256: z.string().nullable(),
    scan_result: z.string().nullable(),
    created_by: z.string().uuid().nullable().openapi({
      description:
        "Recorded creator identifier, or null when unknown. Does not imply an actor kind.",
    }),
    creator: z
      .object({ kind: z.enum(["user", "system_account"]), id: z.string().uuid() })
      .nullable()
      .describe(
        "Creator kind established by a retained original creation audit event matching created_by. Null when unknown or ambiguous.",
      ),
    creator_name: z
      .string()
      .nullable()
      .optional()
      .describe(
        "Display name of the established creator: the person's display name or the system account's name. Only on a single file and only for readers of the identity directory; null otherwise.",
      ),
    creator_api_key_name: z
      .string()
      .nullable()
      .optional()
      .describe(
        "Name of the API key the creator uploaded the file with, when the creation audit names one. Only on a single file and only for readers of the identity directory.",
      ),
    created_at: z.string(),
    updated_at: z.string(),
    replaced_at: z.string().nullable(),
    version: z.number().int().positive().describe("Number of the current content version."),
    deleted_at: z.string().nullable(),
    slug: z.string().nullable(),
    reference: z.string().nullable(),
    description: z.string().nullable(),
    description_source: CatalogSourceSchema,
    category: z.string(),
    category_source: CatalogSourceSchema,
  })
  .openapi("File");

export const InlineUploadSchema = z
  .object({
    filename: z.string().min(1).max(255),
    content_type: z.string().max(200).optional(),
    content_base64: z.string().min(1),
  })
  .openapi("InlineUpload");

const SHA256_REGEX = /^[0-9a-f]{64}$/;

export const MAX_STREAM_UPLOAD_BYTES = 5 * 1024 * 1024 * 1024;

export const MAX_FINALIZE_VERIFY_BYTES = MAX_STREAM_UPLOAD_BYTES;

const BatchCreateEntrySchema = z
  .object({
    filename: z.string().min(1).max(255),
    content_type: z.string().max(200).optional(),
    size_bytes: z
      .number()
      .int()
      .nonnegative()
      .max(MAX_STREAM_UPLOAD_BYTES, {
        message: `size_bytes exceeds upload ceiling of ${MAX_STREAM_UPLOAD_BYTES} bytes`,
      }),
    sha256: z.string().regex(SHA256_REGEX).optional(),
  })
  .openapi("BatchCreateEntry");

export const BatchCreateRequestSchema = z
  .object({ files: z.array(BatchCreateEntrySchema).min(1).max(100) })
  .openapi("BatchCreateRequest");

export const BatchCreateResponseEntrySchema = z
  .object({
    id: FileIdSchema,
    upload_url: z.string().openapi({
      description:
        "Authenticated relative engine PUT endpoint; empty for dedup hits. Carry the normal Bearer credential only when the URL is relative.",
    }),
    headers: z.record(z.string(), z.string()).openapi({
      description: "Required upload headers, including the known content-length.",
    }),
    expires_in: z.number().int().nonnegative(),
    dedup: z.boolean(),
  })
  .openapi("BatchCreateResponseEntry");

export const BatchCreateResponseSchema = z
  .object({ files: z.array(BatchCreateResponseEntrySchema) })
  .openapi("BatchCreateResponse");

export const FinalizeRequestSchema = z
  .object({ sha256: z.string().regex(SHA256_REGEX) })
  .openapi("FinalizeRequest");

export const UploadedFileSchema = FileSchema.extend({
  dedup: z.boolean().optional().openapi({
    description:
      "True when a file with this content already existed: the transferred bytes were verified and discarded, and this is the existing file. A separate upload id is gone. False when the upload became a new file.",
  }),
}).openapi("UploadedFile");

export { FILE_LINK_RESOURCE_TYPES };

const FileLinkResourceTypeSchema = z.enum(FILE_LINK_RESOURCE_TYPES).openapi("FileLinkResourceType");

export const LinkRequestSchema = z
  .object({
    resource_type: FileLinkResourceTypeSchema,
    resource_id: z.string().uuid(),
    slug: z.string().min(1).max(128).optional(),
    role: z.string().min(1).max(64).optional(),
  })
  .openapi("LinkRequest");

export const FileLinkSchema = z
  .object({
    id: z.string().uuid(),
    file_id: FileIdSchema,
    resource_type: z.string(),
    resource_id: z.string().uuid(),
    slug: z.string().nullable(),
    role: z.string().nullable(),
    created_at: z.string(),
  })
  .openapi("FileLink");

export const FileStatsSchema = z
  .object({
    total: z.number().int().nonnegative(),
    by_status: z.record(z.string(), z.number().int().nonnegative()),
    by_size_bucket: z.record(z.string(), z.number().int().nonnegative()),
    dedup_hits: z.number().int().nonnegative(),
    scan_verdicts: z.record(z.string(), z.number().int().nonnegative()),
  })
  .openapi("FileStats");

const LINKED_TO_RESOURCE_TYPES_PATTERN = FILE_LINK_RESOURCE_TYPES.join("|");
const LINKED_TO_PATTERN = new RegExp(
  `^(?:${LINKED_TO_RESOURCE_TYPES_PATTERN}):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`,
);

export const ListFilesQuerySchema = z
  .object({
    description_source: z.enum(["llm", "human"]).optional(),
    status: FileStatusSchema.optional(),
    linked_to: z.string().regex(LINKED_TO_PATTERN).optional(),
    category: CategoryFilterSchema.optional(),
    q: z.string().min(1).max(200).optional(),
    sort: z.enum(["filename", "content_type", "size_bytes", "status", "created_at"]).optional(),
    order: z.enum(["asc", "desc"]).optional(),
    group_by: CatalogGroupBySchema.optional(),
    cursor: z.string().optional(),
    offset: z.coerce.number().int().min(0).optional(),
    limit: z.coerce.number().int().positive().max(100).optional(),
  })
  .openapi("ListFilesQuery");

const FileListItemSchema = FileSchema.extend({
  usage: z.object({
    workflows: z.number().int().nonnegative(),
    conversations: z.number().int().nonnegative(),
  }),
}).openapi("FileListItem");

export const FileListResponseSchema = z
  .object({
    items: z.array(FileListItemSchema),
    total: z.number().int().nonnegative(),
    next_cursor: z.string().nullable().optional(),
  })
  .openapi("FileList");

export const UpdateFileSchema = z
  .object({
    filename: z.string().trim().min(1).max(255).optional(),
    description: DescriptionSchema.nullable().optional(),
    accept_description: AcceptDescriptionSchema.optional(),
    category: CategorySchema.nullable().optional(),
  })
  .refine(
    (body) =>
      body.filename !== undefined || body.description !== undefined || body.category !== undefined,
    { message: "send at least one of filename, description, category" },
  )
  .refine(descriptionAcceptanceValid, {
    message: "accept_description requires the exact nonempty description",
    path: ["accept_description"],
  })
  .openapi("UpdateFile");

export const FileUsageSchema = z
  .object({
    workflows: z.array(z.object({ id: z.string().uuid(), name: z.string() })),
    conversations: z.array(z.object({ id: z.string().uuid(), title: z.string().nullable() })),
    other: z.number().int().nonnegative(),
    other_links: z
      .array(
        z.object({
          resource_type: FileLinkResourceTypeSchema,
          id: z.string().uuid(),
          name: z.string().nullable(),
        }),
      )
      .describe(
        "The non-conversation records that link this file; `name` is set only when the record still exists and the caller may read its kind. Counted in `other`.",
      ),
  })
  .openapi("FileUsage");

const FileVersionActorSchema = z
  .object({ kind: z.enum(["user", "system_account"]), id: z.string().uuid() })
  .nullable()
  .openapi("FileVersionActor");

export const FileVersionSchema = z
  .object({
    version: z.number().int().positive(),
    current: z.boolean().describe("True for the content the file serves now."),
    filename: z.string(),
    content_type: z.string().nullable(),
    size_bytes: z.number().int().nonnegative(),
    sha256: z.string().nullable(),
    restored_from: z
      .number()
      .int()
      .positive()
      .nullable()
      .describe("Version this content was restored from, or null for an upload."),
    uploaded_at: z.string().describe("When this content became the file's content."),
    uploaded_by: FileVersionActorSchema.describe(
      "Who uploaded or restored this content. Null when unknown.",
    ),
    replaced_at: z
      .string()
      .nullable()
      .describe("When newer content replaced this one. Null for the current version."),
  })
  .openapi("FileVersion");

export const FileVersionListSchema = z
  .object({ items: z.array(FileVersionSchema) })
  .openapi("FileVersionList");

export const FILE_VERSION_RETENTION = 20;

export { MAX_INLINE_BYTES } from "@shared/files-constants.ts";

export type FileWire = z.infer<typeof FileSchema>;
export type InlineUpload = z.infer<typeof InlineUploadSchema>;
export type BatchCreateRequest = z.infer<typeof BatchCreateRequestSchema>;
export type BatchCreateResponse = z.infer<typeof BatchCreateResponseSchema>;
export type FinalizeRequest = z.infer<typeof FinalizeRequestSchema>;
export type LinkRequest = z.infer<typeof LinkRequestSchema>;
export type FileLinkWire = z.infer<typeof FileLinkSchema>;
export type FileStats = z.infer<typeof FileStatsSchema>;
export type FileUsage = z.infer<typeof FileUsageSchema>;
export type FileVersionWire = z.infer<typeof FileVersionSchema>;
export type ListFilesQuery = z.infer<typeof ListFilesQuerySchema>;
