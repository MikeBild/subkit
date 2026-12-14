import { z } from "@hono/zod-openapi";
import {
  BODY_SIZE_BUCKETS,
  MAX_MODEL_SCHEMA_VIOLATIONS,
  MODEL_FINISH_REASONS,
  MODEL_PROVIDER_ERROR_KINDS,
  PLACEHOLDER_TYPES,
  STATUS_CLASSES,
} from "./core/sensitive-diagnostics.ts";

export const ModelFailureDiagnosticsSchema = z
  .object({
    finish_reason: z
      .enum(MODEL_FINISH_REASONS)
      .optional()
      .describe("Why the model stopped answering. length means it reached max_output_tokens."),
    output_tokens: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe("Tokens the model wrote before it stopped."),
    max_output_tokens: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe("Output token limit the model step ran with."),
    provider_error_kind: z
      .enum(MODEL_PROVIDER_ERROR_KINDS)
      .optional()
      .describe("Kind of AI provider failure. Never the provider's message."),
    schema_violations: z
      .array(
        z.object({
          path: z
            .string()
            .describe(
              "JSON Pointer into the answer, built only from property names declared in output_schema and array indexes; * marks a part that is not declared.",
            ),
          keyword: z.string().describe("JSON Schema keyword that failed, such as maxLength."),
        }),
      )
      .max(MAX_MODEL_SCHEMA_VIOLATIONS)
      .optional()
      .describe("Where the answer broke the step's output_schema. Never the values."),
  })
  .describe(
    "Safe facts about a failed model step: finish reason, token counts, provider error kind and schema paths. Never prompt, input or answer values.",
  )
  .openapi("ModelFailureDiagnostics");

const PlaceholderTypesSchema = z
  .record(z.string(), z.enum(PLACEHOLDER_TYPES))
  .describe(
    "JSON type each resolved body placeholder produced, keyed by placeholder path such as input.body.app.argv. Never the value.",
  );
const BodySizeSchema = z
  .enum(BODY_SIZE_BUCKETS)
  .describe("Coarse size of the request body that was built.");

const RequestDigestSchema = z
  .object({
    header_keys: z.array(z.string()),
    query_keys: z.array(z.string()),
    body_kind: z.string(),
    placeholder_types: PlaceholderTypesSchema.optional(),
    body_size: BodySizeSchema.optional(),
  })
  .openapi("RequestDigest");

const PaginationCheckpointSchema = z
  .object({
    page_idx: z.number().int().min(0),
    accumulated_count: z.number().int().min(0),
    signature: z.string(),
  })
  .openapi("PaginationCheckpoint");

const RequestPaginationSummarySchema = z
  .object({
    strategy: z.enum(["offset", "page", "cursor", "link"]),
    pages: z.number().int().min(0),
    items: z.number().int().min(0),
    duplicates_dropped: z.number().int().min(0),
    complete: z.boolean(),
    truncated: z.boolean(),
    limit: z.enum(["max_pages", "max_items", "max_bytes", "duplicate_page"]).nullable(),
    rereads: z.number().int().min(0).optional(),
  })
  .openapi("RequestPaginationSummary");

const ConnectorResolutionSummarySchema = z
  .object({
    step_key: z.string(),
    connector_id: z.string(),
    connector_slug: z.string(),
    driver: z.string(),
    requested_environment: z.enum(["dev", "prod"]),
    resolved_environment: z.enum(["dev", "prod"]),
    auth_method: z.enum([
      "none",
      "bearer",
      "header",
      "query",
      "basic",
      "oauth2_static",
      "oauth2_refreshed",
      "aws_sigv4",
      "token_mint_static",
      "token_mint_refreshed",
      "signed_jwt",
      "oauth2_client",
      "oauth2_private_key",
    ]),
    base_url: z.string().nullable().optional(),
  })
  .openapi("ConnectorResolutionSummary");

const HttpRequestMetaSchema = z
  .object({
    driver: z.literal("http"),
    method: z.string(),
    url: z.string().nullable(),
    status: z.number().int().optional(),
    bytes_in: z.number().int().optional(),
    bytes_out: z.number().int().nonnegative().optional(),
    idempotency_key: z.string().optional(),
    connector: ConnectorResolutionSummarySchema,
    digest: RequestDigestSchema.optional(),
    pages_fetched: z.number().int().min(0).optional(),
    resumed_from_page: z.number().int().min(0).optional(),
    resumed_accumulated_count: z.number().int().min(0).optional(),
    pagination_checkpoint: PaginationCheckpointSchema.optional(),
    pagination: RequestPaginationSummarySchema.optional(),
    unresolved_placeholders: z.array(z.string()).optional(),
    extras: z.record(z.string(), z.unknown()).optional(),
  })
  .openapi("HttpRequestMeta");

const GraphqlRequestMetaSchema = z
  .object({
    driver: z.literal("graphql"),
    method: z.string(),
    status: z.number().int(),
    connector: ConnectorResolutionSummarySchema,
    operation_name: z.string().optional(),
    pagination: RequestPaginationSummarySchema.optional(),
    extras: z.record(z.string(), z.unknown()).optional(),
  })
  .openapi("GraphqlRequestMeta");

const PostgresRequestMetaSchema = z
  .object({
    driver: z.literal("postgres"),
    query_preview: z.string(),
    row_count: z.number().int().nullable(),
    transaction: z.boolean(),
    cursor: z.boolean(),
    connector: ConnectorResolutionSummarySchema,
    row_count_per_statement: z.array(z.number().int().nullable()).optional(),
    extras: z.record(z.string(), z.unknown()).optional(),
  })
  .openapi("PostgresRequestMeta");

const S3RequestMetaSchema = z
  .object({
    driver: z.literal("s3"),
    method: z.string(),
    status: z.number().int().optional(),
    refused: z.literal(true).optional(),
    key: z.string().optional(),
    prefix: z.string().optional(),
    bytes_out: z.number().int().nonnegative().optional(),
    connector: ConnectorResolutionSummarySchema,
    extras: z.record(z.string(), z.unknown()).optional(),
  })
  .openapi("S3RequestMeta");

const SftpRequestMetaSchema = z
  .object({
    driver: z.literal("sftp"),
    method: z.string(),
    status: z.number().int().optional(),
    path: z.string(),
    entry_count: z.number().int().nonnegative().optional(),
    bytes_in: z.number().int().nonnegative().optional(),
    bytes_out: z.number().int().nonnegative().optional(),
    connector: ConnectorResolutionSummarySchema,
    extras: z.record(z.string(), z.unknown()).optional(),
  })
  .openapi("SftpRequestMeta");

const McpRequestMetaSchema = z
  .object({
    driver: z.literal("mcp"),
    operation: z.string(),
    bytes_in: z.number().int().min(0),
    tool_name: z.string().optional(),
    connector: ConnectorResolutionSummarySchema,
    extras: z.record(z.string(), z.unknown()).optional(),
  })
  .openapi("McpRequestMeta");

const ConnectorlessRequestMetaSchema = z
  .object({
    driver: z.literal("connectorless"),
    method: z.string(),
    url: z.string().nullable(),
    status: z.number().int().optional(),
    bytes_in: z.number().int().optional(),
    bytes_out: z.number().int().nonnegative().optional(),
    idempotency_key: z.string().optional(),
    unresolved_placeholders: z.array(z.string()).optional(),
    digest: RequestDigestSchema.optional(),
    pages_fetched: z.number().int().min(0).optional(),
    resumed_from_page: z.number().int().min(0).optional(),
    resumed_accumulated_count: z.number().int().min(0).optional(),
    pagination_checkpoint: PaginationCheckpointSchema.optional(),
    pagination: RequestPaginationSummarySchema.optional(),
    extras: z.record(z.string(), z.unknown()).optional(),
  })
  .openapi("ConnectorlessRequestMeta");

const ErrorRequestMetaSchema = z
  .object({
    driver: z.literal("error"),
    method: z.string().optional(),
    url: z.string().nullable().optional(),
    unresolved_placeholders: z.array(z.string()).optional(),
    digest: RequestDigestSchema.optional(),
    extras: z.record(z.string(), z.unknown()).optional(),
  })
  .openapi("ErrorRequestMeta");

const SensitiveRequestMetaSchema = z
  .object({
    driver: z.literal("sensitive"),
    pagination: RequestPaginationSummarySchema.optional(),
    connector: z
      .object({ connector_id: z.string(), connector_slug: z.string() })
      .optional()
      .openapi("SensitiveConnectorRef"),
    status_class: z
      .enum(STATUS_CLASSES)
      .optional()
      .describe(
        "Class of the upstream answer of a failed step: 2xx, 3xx, 4xx, 5xx, network or timeout. Never the exact status.",
      ),
    placeholder_types: PlaceholderTypesSchema.optional(),
    body_size: BodySizeSchema.optional(),
    model: ModelFailureDiagnosticsSchema.optional(),
    extras: z.record(z.string(), z.unknown()).optional(),
  })
  .openapi("SensitiveRequestMeta");

const SandboxRequestMetaSchema = z
  .object({
    driver: z.literal("sandbox"),
    ticks: z.number().int().min(0),
    duration_ms: z.number().int().min(0),
    peak_memory_bytes: z.number().int().min(0).nullable(),
    extras: z.record(z.string(), z.unknown()).optional(),
  })
  .openapi("SandboxRequestMeta");

export const RequestMetaSchema = z
  .discriminatedUnion("driver", [
    HttpRequestMetaSchema,
    GraphqlRequestMetaSchema,
    PostgresRequestMetaSchema,
    S3RequestMetaSchema,
    SftpRequestMetaSchema,
    McpRequestMetaSchema,
    ConnectorlessRequestMetaSchema,
    ErrorRequestMetaSchema,
    SensitiveRequestMetaSchema,
    SandboxRequestMetaSchema,
  ])
  .openapi("RequestMeta");
