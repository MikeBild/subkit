import { z } from "zod";
import { decryptSecret, encryptSecret } from "../crypto/index.ts";
import { DEVICE_STEP_ERROR_CODES, DEVICE_STEP_REMEDIES } from "../devices/core/step-output.ts";
import { classifyFailure, type PreviewClassification } from "./core/classify.ts";
import {
  failureModelDiagnostics,
  failureStatusClass,
  isBodySizeBucket,
  recordedPlaceholderTypes,
  type StatusClass,
} from "./core/sensitive-diagnostics.ts";
import type { RequestMeta, SensitiveConnectorRef, SensitiveOutputField } from "./types.ts";

const SensitivePayloadSchema = z
  .object({
    $sensitive: z.literal(true),
    ciphertext: z.string(),
    iv: z.string(),
    auth_tag: z.string(),
  })
  .strict();

export function isSensitivePayload(value: unknown): boolean {
  return SensitivePayloadSchema.safeParse(value).success;
}

export function protectExecutionPayload(
  value: unknown,
  tenant: string,
  execution: string,
  slot: string,
) {
  const encrypted = encryptSecret(
    JSON.stringify(value ?? null),
    JSON.stringify([tenant, execution, slot]),
  );
  return {
    $sensitive: true as const,
    ciphertext: Buffer.from(encrypted.ciphertext).toString("base64"),
    iv: Buffer.from(encrypted.iv).toString("base64"),
    auth_tag: Buffer.from(encrypted.auth_tag).toString("base64"),
  };
}

export function recoverExecutionPayload(
  value: unknown,
  tenant: string,
  execution: string,
  slot = "input",
): unknown {
  if (!isSensitivePayload(value)) return value;
  const payload = SensitivePayloadSchema.parse(value);
  return JSON.parse(
    decryptSecret(
      {
        ciphertext: Buffer.from(payload.ciphertext, "base64"),
        iv: Buffer.from(payload.iv, "base64"),
        auth_tag: Buffer.from(payload.auth_tag, "base64"),
      },
      JSON.stringify([tenant, execution, slot]),
    ),
  );
}

const safeFailureCodes = new Set([
  ...DEVICE_STEP_ERROR_CODES,
  "request_outside_declared_boundary",
  "request_host_not_allowed",
  "request_destination_unbounded",
  "execution_authority_changed",
  "execution_boundary_mismatch",
  "execution_authority_required",
  "execution_authority_expired",
  "execution_authority_exhausted",
  "execution_authority_revoked",
  "execution_authentication_unavailable",
  "connector_disabled",
  "connector_not_found",
  "connector_environment_mismatch",
  "prepared_credential_unavailable",
  "llm_spend_limit_reached",
  "llm_budget_exceeded",
  "llm_spend_limit_reached",
  "authority_redirect_denied",
  "sensitive_resume_forbidden",
  "sensitive_execution_unsupported",
  "graphql_pagination_incomplete",
  "graphql_pagination_not_read_only",
  "pagination_limit_reached",
  "pagination_link_foreign",
  "pagination_link_unsupported",
  "pagination_link_loop",
  "pagination_short_page",
  "pagination_truncated",
  "pagination_duplicate_page",
  "pagination_cursor_repeated",
  "pagination_stop_when_failed",
  "upstream_rate_limited",
  "graphql_endpoint_invalid",
  "graphql_path_required",
  "data_selector_error",
  "input_schema_violation",
  "output_transform_failed",
  "model_output_truncated",
  "model_output_invalid",
  "model_output_schema_invalid",
  "model_provider_error",
  "model_declined",
  "model_step_timeout",
  "invalid",
  "caller_required",
  "caller_saved_workflow_required",
  "skipped_dependency_held",
  "skipped",
  "caller_tenant_mismatch",
  "caller_product_mismatch",
  "caller_kind_mismatch",
  "aborted",
  "timed_out",
  "engine_stopped_during_write",
  "mcp_timeout_during_write",
  "mcp_transport_during_write",
  "sandbox_memory",
  "sandbox_interrupt",
  "sandbox_timeout",
  "sandbox_syntax",
  "sandbox_runtime",
  "sandbox_marshal",
  "sandbox_stdlib_init",
  "sandbox_input_body",
  "sandbox_input_event_type",
  "sandbox_input_event_id",
  "sandbox_input_attributes",
  "sandbox_input_purpose",
  "sandbox_input_delivery_request",
  "sandbox_input_recipient",
  "sandbox_input_action_url",
]);

const SAFE_FAILURE_MESSAGES: Readonly<Record<string, string>> = {
  output_transform_failed:
    "The workflow output transform failed. Check the output transform against the final step output and validate the workflow before retrying.",
  execution_authority_required:
    "No approval covers this run. Review and approve the workflow, then run again. Nothing was sent by this step.",
  execution_authority_expired:
    "The approval for this workflow has expired. Renew the approval, then run again. Nothing was sent by this step.",
  execution_authority_exhausted:
    "The approval for this workflow is used up. Approve more runs, then run again. Nothing was sent by this step.",
  execution_authority_revoked:
    "The approval for this workflow was revoked. Approve the workflow again, then run again. Nothing was sent by this step.",
  execution_authority_changed:
    "The run would do something its approval does not cover. Review what changed and approve it, then run again. Nothing was sent by this step.",
  skipped: "This step was skipped by the workflow's control flow or after an earlier step failed.",
  mcp_transport_during_write:
    "The connection failed while sending a change. Check the target before running the step again.",
  mcp_timeout_during_write:
    "A tool did not answer in time while it was sending a change. It may have reached the target; check there before you run it again.",
  engine_stopped_during_write:
    "The engine stopped while a step was sending a change. It may have reached the target; check there before you run it again.",
  graphql_pagination_incomplete:
    "GraphQL pages are incomplete. Check pageInfo, totalCount, cursor continuity and configured limits before retrying.",
  graphql_pagination_not_read_only:
    "Cursor pagination requires a read-only GraphQL query. Remove mutations from this step.",
  data_selector_error:
    "The step data selector failed. Check its expression against the connector response structure and validate the workflow before retrying.",
  pagination_limit_reached:
    "Pagination reached its configured page, item or size limit before the endpoint ended. Raise the limit or narrow the request.",
  pagination_link_foreign:
    "The next-page link pointed to another host. Nothing was sent there; check the endpoint before retrying.",
  pagination_link_unsupported:
    "The next-page link changed the request beyond the declared paging parameters. Check link_params before retrying.",
  pagination_link_loop:
    "The next-page link repeated an earlier page. Check the endpoint's paging before retrying.",
  pagination_duplicate_page:
    "A page repeated an earlier page, so pagination stopped and this step's result may be incomplete.",
  pagination_cursor_repeated:
    "The next-page cursor repeated an earlier one. Check the cursor path before retrying.",
  pagination_stop_when_failed:
    "The pagination stop_when function failed or did not return true or false. Fix it before retrying.",
  pagination_short_page:
    "The server returned fewer items than requested while more pages exist. Lower page_size to the vendor maximum.",
  upstream_rate_limited:
    "The vendor's rate limit does not reset before the step or workflow deadline. Retry after the limit resets.",
  graphql_endpoint_invalid:
    "The GraphQL address must be a fixed GraphQL endpoint path ending in /graphql on the connector's own host, for example /graphql.",
  graphql_path_required: "A GraphQL step on an HTTP connector needs a fixed path such as /graphql.",
  pagination_truncated:
    "Pagination stopped at its configured limit, so this step's result is incomplete.",
  skipped_dependency_held:
    "This step was skipped because an earlier write step was held in the test run.",
  caller_saved_workflow_required: "This caller can only run a saved workflow version, not a draft.",
  model_output_truncated:
    "The model's answer reached the step's max_output_tokens before its JSON was complete. Raise max_output_tokens on the model step or ask for a shorter answer, then run again.",
  model_output_invalid:
    "The model's answer does not match the step's output_schema. The run view lists the schema paths that failed; adjust the prompt or the output_schema, then run again.",
  model_output_schema_invalid:
    "The model step's output_schema is not a usable JSON Schema. Fix it, then run again.",
  model_provider_error:
    "The AI provider could not complete the model call. The run view names the kind of provider error; retry, or check the AI connection under Settings › AI & models.",
  model_declined:
    "The model declined the task because the prompt or the data did not give it what it needed. Check the prompt and the data handed to the step, then run again.",
  model_step_timeout:
    "The model step took longer than its timeout_ms. Raise timeout_ms or ask for a shorter answer, then run again.",
  ...Object.fromEntries(
    Object.entries(DEVICE_STEP_REMEDIES).map(([code, remedy]) => [
      code,
      `${remedy.message} ${remedy.guidance}`,
    ]),
  ),
};

const SAFE_CLASS_MESSAGES: Readonly<Partial<Record<PreviewClassification, string>>> = {
  auth_failed:
    "The connected service rejected the sign-in. Reconnect the connector, then run again. Nothing was changed by this step.",
  authority_mismatch:
    "The approval no longer covers what this run would do. Review and renew the approval, then run again.",
  connector_missing:
    "A connector this run needs does not exist in this environment. Add it, then run again.",
  connector_unavailable:
    "A connector this run needs is disabled or has no usable credential. Reconnect or enable it, then run again.",
  budget_exhausted:
    "The token allowance is used up. Raise the limit or wait for the month to roll over.",
  rate_limited: "The service's rate limit stopped this run. Retry after the limit resets.",
  timeout: "A step took longer than its time limit. Retry, or raise the limit.",
  placeholder_unresolved:
    "A step referred to a value that was not available. Check the workflow's inputs and earlier steps.",
  schema_mismatch:
    "The service answered in an unexpected shape. Check the step's data selector against the response.",
  incomplete_read: "The run stopped before every page was read, so its result would be incomplete.",
  payload_invalid:
    "The message a step built is malformed and was not sent. Fix how the step builds it; the approval still fits.",
};

const PROTECTED_MESSAGE = "Sensitive execution failed.";

export interface SensitiveFailure {
  code: string;
  message: string;
  error_class?: PreviewClassification;
  status_class?: StatusClass;
}

export function sensitiveRunError(error: unknown): Error {
  const code = (error as { code?: unknown } | null)?.code;
  return Object.assign(new Error("Sensitive execution could not be resumed or run."), {
    code:
      typeof code === "string" && safeFailureCodes.has(code) ? code : "sensitive_execution_failure",
  });
}

export function sensitiveFailure(
  code?: string,
  message?: string,
  status?: StatusClass | null,
): SensitiveFailure {
  const failure = protectedFailure(code, message);
  return status ? { ...failure, status_class: status } : failure;
}

function protectedFailure(code?: string, message?: string): SensitiveFailure {
  const safeCode = code && safeFailureCodes.has(code) ? code : "sensitive_execution_failure";
  const specific = SAFE_FAILURE_MESSAGES[safeCode];
  if (!code || specific) return { code: safeCode, message: specific ?? PROTECTED_MESSAGE };
  const error_class = classifyFailure({
    status: "failed",
    error: { code, message: message ?? "" },
  });
  const classMessage = SAFE_CLASS_MESSAGES[error_class];
  if (safeCode === code) return { code: safeCode, message: classMessage ?? PROTECTED_MESSAGE };
  return classMessage
    ? { code: safeCode, message: classMessage, error_class }
    : { code: safeCode, message: PROTECTED_MESSAGE };
}

function sensitiveConnectorRef(meta: RequestMeta): SensitiveConnectorRef | undefined {
  const connector = "connector" in meta ? meta.connector : undefined;
  if (!connector?.connector_id) return undefined;
  return { connector_id: connector.connector_id, connector_slug: connector.connector_slug };
}

function fieldOf(value: unknown, key: string): unknown {
  return value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined;
}

export function sensitiveStatusClass(
  meta: RequestMeta | null | undefined,
  error: unknown,
): StatusClass | null {
  return failureStatusClass(error, fieldOf(meta, "status"));
}

function sensitiveDiagnostics(meta: RequestMeta | null | undefined, error: unknown) {
  if (!error) return {};
  const status = sensitiveStatusClass(meta, error);
  const source = meta?.driver === "sensitive" ? meta : fieldOf(meta, "digest");
  const types = recordedPlaceholderTypes(fieldOf(source, "placeholder_types"));
  const size = fieldOf(source, "body_size");
  const model = failureModelDiagnostics(error, meta?.driver === "sensitive" ? meta : null);
  return {
    ...(status ? { status_class: status } : {}),
    ...(types ? { placeholder_types: types } : {}),
    ...(isBodySizeBucket(size) ? { body_size: size } : {}),
    ...(model ? { model } : {}),
  };
}

export function sensitiveRequestMeta(
  meta: RequestMeta | null | undefined,
  error?: unknown,
): RequestMeta | null {
  const diagnostics = sensitiveDiagnostics(meta, error);
  const diagnosed = Object.keys(diagnostics).length > 0;
  if (!meta) return diagnosed ? { driver: "sensitive", ...diagnostics } : null;
  const pagination = "pagination" in meta ? meta.pagination : undefined;
  const connector = sensitiveConnectorRef(meta);
  if (!pagination && !connector && !diagnosed) return null;
  return {
    driver: "sensitive",
    ...(pagination
      ? {
          pagination: {
            strategy: pagination.strategy,
            pages: pagination.pages,
            items: pagination.items,
            duplicates_dropped: pagination.duplicates_dropped,
            complete: pagination.complete,
            truncated: pagination.truncated,
            limit: pagination.limit,
            ...(pagination.rereads !== undefined ? { rereads: pagination.rereads } : {}),
          },
        }
      : {}),
    ...(connector ? { connector } : {}),
    ...diagnostics,
  };
}

function sensitiveFieldOf(value: unknown): SensitiveOutputField {
  if (value === undefined) return { type: "missing" };
  if (value === null) return { type: "null" };
  if (Array.isArray(value)) return { type: "array", length: value.length };
  const kind = typeof value;
  if (kind === "string" || kind === "number" || kind === "boolean") return { type: kind };
  return { type: "object" };
}

export function sensitiveOutputShape(
  output: unknown,
  outputSchema: unknown,
): Record<string, SensitiveOutputField> {
  const properties =
    outputSchema && typeof outputSchema === "object" && !Array.isArray(outputSchema)
      ? (outputSchema as { properties?: unknown }).properties
      : undefined;
  if (!properties || typeof properties !== "object" || Array.isArray(properties)) return {};
  const record =
    output && typeof output === "object" && !Array.isArray(output)
      ? (output as Record<string, unknown>)
      : {};
  return Object.fromEntries(
    Object.keys(properties).map((key) => [
      key,
      sensitiveFieldOf(Object.hasOwn(record, key) ? record[key] : undefined),
    ]),
  );
}

export async function authorizeSensitiveResume(
  db: import("../db/client.ts").Db,
  row: { tenant_id: string; caller_context: unknown },
  principal?: import("../auth/types.ts").ResolvedPrincipal | null,
  internal = false,
): Promise<void> {
  const { CallerContextSchema, callerFromPrincipal } = await import("./caller-context.ts");
  const { isDeepStrictEqual } = await import("node:util");
  const caller = row.caller_context ? CallerContextSchema.parse(row.caller_context) : null;
  if (
    !internal &&
    (!principal ||
      !caller ||
      !isDeepStrictEqual(
        caller,
        callerFromPrincipal(principal, row.tenant_id, caller.productId ?? undefined),
      ))
  ) {
    throw Object.assign(new Error("Sensitive resume requires the original authenticated caller."), {
      code: "sensitive_resume_forbidden",
    });
  }
  if (caller) {
    if (!z.string().uuid().safeParse(caller.principalId).success) {
      throw Object.assign(new Error("Sensitive resume requires an active internal principal."), {
        code: "sensitive_resume_forbidden",
      });
    }
    const { and, eq } = await import("drizzle-orm");
    const { users, systemAccounts } = await import("../db/schema/index.ts");
    const active =
      caller.principalKind === "user"
        ? (
            await db
              .select({ deleted_at: users.deleted_at, status: users.status })
              .from(users)
              .where(and(eq(users.tenant_id, row.tenant_id), eq(users.id, caller.principalId)))
              .limit(1)
          )[0]
        : (
            await db
              .select({ deleted_at: systemAccounts.deleted_at })
              .from(systemAccounts)
              .where(
                and(
                  eq(systemAccounts.tenant_id, row.tenant_id),
                  eq(systemAccounts.id, caller.principalId),
                ),
              )
              .limit(1)
          )[0];
    if (
      !active ||
      active.deleted_at !== null ||
      ("status" in active && active.status !== "active")
    ) {
      throw Object.assign(new Error("Sensitive resume caller is no longer active."), {
        code: "sensitive_resume_forbidden",
      });
    }
  }
}
