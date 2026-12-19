import { redactKnownValues } from "@shared/redaction.ts";
import { and, eq } from "drizzle-orm";
import { evaluateHook } from "../../../../auth/hooks.ts";
import { buildMultipartBody, buildRequestPlan } from "../../../../connectors/drivers/http.ts";
import {
  multipartObservationHeaders,
  prepareMultipartBody,
} from "../../../../connectors/drivers/http-multipart.ts";
import { flagConnectorContractFailure } from "../../../../connectors/health-state.ts";
import { endpointKey, resolveSigV4Target, resolveUrl } from "../../../../connectors/index.ts";
import { flagConnectorAuthFailure } from "../../../../connectors/reauth.ts";
import { connectorMaskedQueryKeys } from "../../../../connectors/recorded-url.ts";
import { connectorEndpointSchemas } from "../../../../db/schema/index.ts";
import { workflowRequestNeedsApproval } from "../../../../identity/index.ts";
import { logger } from "../../../../logging/index.ts";
import { inspectContentRevisionRequest } from "../../../../workflows/content-publication-boundary.ts";
import {
  GMAIL_SEND_TARGET,
  inspectReportMessage,
  reportInspectionRecord,
} from "../../../../workflows/report-delivery-boundary.ts";
import {
  type ConnectorQuery,
  connectorQueryOf,
  describePagedBodyViolation,
  describeRequestBoundaryViolation,
  pagedBodyGuard,
  requestBoundary,
  requestBoundaryViolation,
} from "../../../../workflows/request-boundary.ts";
import {
  bodyByteLength,
  bodySizeBucket,
  placeholderTypes,
} from "../../../core/sensitive-diagnostics.ts";
import { makeStrategy, type PaginationSpec } from "../../../pagination.ts";
import {
  type MaterializedRequest,
  preparedRequestProof,
  preparedRequestReview,
} from "../../../prepared-request.ts";
import { GOVERNANCE_REFUSALS } from "../../../state.ts";
import type { RequestDigest, RequestMeta, StepResult } from "../../../types.ts";
import { buildStepErrorDetail } from "../../error-detail.ts";
import { requestFailureEvidence, requestRateLimit } from "../circuit-evidence.ts";
import { RequestError } from "../errors.ts";
import type { DoOnePageParams } from "../http-attempt.ts";
import {
  claimDeclaredOwnedDelete,
  type OwnedDeleteClaim,
  settleClaimedOwnedDelete,
} from "../owned-resources.ts";
import { isDocumentedReadOperation } from "../read-operations.ts";
import { isIdempotent, resolveRetryPolicy } from "../retry.ts";
import { checkRequired } from "../shape.ts";
import {
  classifyRequestStepSideEffects,
  type HeldStepResultParams,
  heldStepResult,
  requestRequiresPreparationHold,
} from "../side-effects.ts";
import {
  failedStep,
  type RequestConnector,
  type RequestDispatch,
  type RequestStepDriver,
  recordDriverOutcome,
  setupFailure,
} from "./context.ts";
import {
  type HttpExchange,
  materializePaginatedBody,
  recordedUrl,
  requestIsReadOnly,
} from "./http-exchange.ts";
import { runHttpPages } from "./http-pages.ts";
import { runHttpSinglePage } from "./http-single.ts";

function sameOrigin(url: URL, baseUrl: string | null): boolean {
  if (!baseUrl) return false;
  try {
    return new URL(baseUrl).origin === url.origin;
  } catch {
    return false;
  }
}

type Prepared =
  | { result: StepResult }
  | { exchange: HttpExchange; owned_delete?: OwnedDeleteClaim };

interface HttpTarget {
  base_url: URL;
  active_credential_id: string | null;
  signed_jwt: DoOnePageParams["signed_jwt"];
  sigv4: DoOnePageParams["sigv4"];
  stored_credential_used: boolean;
  connector_query: ConnectorQuery | null;
  masked_query_keys: string[];
}

async function connectorTarget(
  d: RequestDispatch,
  connector: RequestConnector,
): Promise<HttpTarget | { result: StepResult }> {
  const { p } = d;
  d.state.activeConnector = connector;
  const pathOrUrl = d.parts.path ?? d.parts.url ?? "/";
  if (
    d.own_credentials.length > 0 &&
    (connector.id !== d.own_connector?.id ||
      !sameOrigin(resolveUrl(connector.base_url, pathOrUrl), connector.base_url))
  ) {
    return {
      result: failedStep(d, {
        code: "credential_boundary_violation",
        message:
          "the request carries the connector's own credential and may only go to the connector's base_url origin",
      }),
    };
  }
  const plan = await buildRequestPlan({
    db: p.ctx.db,
    tenant_id: p.ctx.tenant_id,
    connector,
    path_or_url: pathOrUrl,
    headers: d.parts.headers,
    query: d.parts.query,
    ...(d.own_credentials.length > 0
      ? { redact_log_url: (url: string) => redactKnownValues(url, d.own_credentials) }
      : {}),
  });
  d.state.credentialSnapshot = {
    ...(plan.credential_snapshot ? { credential_snapshot: plan.credential_snapshot } : {}),
    credential_id: plan.credential_id,
    credential_revision: plan.credential_revision,
    connection_authority: plan.connection_authority ?? null,
  };
  for (const [k, v] of Object.entries(plan.headers)) {
    d.parts.headers[k] = v;
  }
  if (d.connector_resolution) {
    d.connector_resolution.auth_method = plan.auth_method;
  }
  return {
    base_url: plan.url,
    active_credential_id: plan.credential_id,
    signed_jwt:
      plan.credential?.mode === "signed_jwt"
        ? { connector, credential: plan.credential }
        : undefined,
    sigv4:
      plan.credential?.mode === "aws_sigv4"
        ? {
            ...resolveSigV4Target(connector.config, connector.id),
            credential: plan.credential,
          }
        : undefined,
    stored_credential_used: plan.stored_credential_used,
    connector_query: connectorQueryOf(
      (connector.config as { static_query?: unknown } | null | undefined)?.static_query,
      plan.credential?.mode === "query" ? Object.keys(plan.credential.query) : [],
    ),
    masked_query_keys: connectorMaskedQueryKeys(connector.config, plan.credential),
  };
}

async function resolveTarget(d: RequestDispatch): Promise<HttpTarget | { result: StepResult }> {
  try {
    if (d.connector) return await connectorTarget(d, d.connector);
    if (!d.parts.url) {
      return {
        result: failedStep(d, {
          code: "missing_url",
          message: "request step requires url or connector_id",
        }),
      };
    }
    const base_url = new URL(d.parts.url);
    for (const [k, v] of Object.entries(d.parts.query)) {
      base_url.searchParams.set(k, String(v));
    }
    return {
      base_url,
      active_credential_id: null,
      signed_jwt: undefined,
      sigv4: undefined,
      stored_credential_used: false,
      connector_query: connectorQueryOf(undefined, []),
      masked_query_keys: [],
    };
  } catch (err) {
    return { result: setupFailure(d, err) };
  }
}

async function policyHookRefusal(
  d: RequestDispatch,
  baseUrl: URL,
  maskedQueryKeys: readonly string[],
): Promise<StepResult | null> {
  const { p } = d;
  if (!p.ctx.principal) return null;
  try {
    const decision = await evaluateHook({
      db: p.ctx.db,
      tenant_id: p.ctx.tenant_id,
      principal: p.ctx.principal,
      requestCtx: {
        method: p.step.method,
        url: baseUrl.toString(),
        recorded_url: recordedUrl(baseUrl, maskedQueryKeys),
        headers: d.parts.headers,
        body: d.parts.body ?? null,
        execution_id: p.ctx.execution_id,
        workflow_id: p.ctx.workflow_id,
        step_id: p.step.id,
      },
      trace_id: p.ctx.trace_id,
    });
    logger.debug({
      module: "execution",
      action: "hook.evaluated",
      hook_id: decision.hook_id ?? null,
      role: p.ctx.principal?.roles?.[0] ?? null,
      decision: decision.allowed ? "allow" : "deny",
      reason: decision.reason ?? null,
    });
    if (!decision.allowed) {
      return failedStep(d, {
        code: "policy.denied",
        message: decision.reason ?? "before-request hook denied",
        details: decision.hook_id ? { hook_id: decision.hook_id } : undefined,
      });
    }
    return null;
  } catch (err) {
    return failedStep(d, buildStepErrorDetail({ code: "hook_error", err }));
  }
}

async function endpointRegistryRow(d: RequestDispatch) {
  const { p } = d;
  const activeConnector = d.state.activeConnector;
  if (!activeConnector || !p.step.path) return null;
  const rows = await p.ctx.db
    .select({
      request_schema: connectorEndpointSchemas.request_schema,
      response_schema: connectorEndpointSchemas.response_schema,
      expected_statuses: connectorEndpointSchemas.expected_statuses,
    })
    .from(connectorEndpointSchemas)
    .where(
      and(
        eq(connectorEndpointSchemas.tenant_id, p.ctx.tenant_id),
        eq(connectorEndpointSchemas.connector_id, activeConnector.id),
        eq(connectorEndpointSchemas.method, p.step.method),
        eq(connectorEndpointSchemas.path, p.step.path),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

function httpBeforeDispatch(x: HttpExchange) {
  const { d } = x;
  return async (request: MaterializedRequest) => {
    if (
      d.p.ctx.hold_writes &&
      requestRequiresPreparationHold(
        d.p.step,
        d.state.activeConnector?.driver,
        d.state.activeConnector?.base_url,
      ) &&
      (d.p.step.side_effects === "write" || !isDocumentedReadOperation(request))
    ) {
      throw new RequestError(
        "Preview request is no longer a supported read operation",
        "authority_invalid",
      );
    }
    const paging = x.paged_body_guard?.(request.body);
    if (paging)
      throw new RequestError(
        `This request is outside the boundary its step declares: ${describePagedBodyViolation(paging)}. Nothing was sent.`,
        "authority_invalid",
        undefined,
        { reason: "request_outside_declared_boundary" },
      );
    const key = request.headers["Idempotency-Key"];
    const idempotencyBase = x.idempotency_base;
    const suffix =
      idempotencyBase && key?.startsWith(`${idempotencyBase}:`)
        ? key.slice(idempotencyBase.length + 1)
        : null;
    const policy = await d.before_dispatch(d.state.credentialSnapshot, {
      ...request,
      ...(key !== undefined && suffix !== null && /^(0|[1-9][0-9]*)$/.test(suffix)
        ? { generated_idempotency: { key, page: Number(suffix) } }
        : {}),
    });
    x.last_request = request;
    return d.own_credentials.length > 0 || d.p.step.boundary?.allowed_hosts !== undefined
      ? { redirect: "manual" as const }
      : policy;
  };
}

function heldHttpResult(
  d: RequestDispatch,
  idempotencyBase: string | null,
  preparedMultipart: Awaited<ReturnType<typeof prepareMultipartBody>> | undefined,
  maskedQueryKeys: readonly string[],
  held: HeldStepResultParams,
): StepResult {
  const { p } = d;
  const proof = held.url
    ? preparedRequestProof(
        p.ctx.tenant_id,
        d.authority_snapshot(),
        {
          method: held.method,
          url: held.url,
          headers: {
            ...(preparedMultipart ? multipartObservationHeaders(held.headers ?? {}) : held.headers),
            ...(idempotencyBase ? { "Idempotency-Key": `${idempotencyBase}:0` } : {}),
          },
          body: held.body,
          ...(preparedMultipart ? preparedMultipart.observation : {}),
          ...(idempotencyBase
            ? { generated_idempotency: { key: `${idempotencyBase}:0`, page: 0 } }
            : {}),
          ...(p.resolved_body_file ? { unsupported_body: true } : {}),
        },
        d.max_attempts,
      )
    : null;
  const review =
    proof && held.url
      ? preparedRequestReview({
          method: held.method,
          url: recordedUrl(held.url, maskedQueryKeys),
          headers: preparedMultipart
            ? multipartObservationHeaders(held.headers ?? {})
            : (held.headers ?? {}),
          body: held.body,
          ...(preparedMultipart ? preparedMultipart.observation : {}),
        })
      : null;
  const metadata = held.request_meta ?? {
    driver: "connectorless" as const,
    method: held.method,
    url: held.url ? recordedUrl(held.url, maskedQueryKeys) : held.url,
  };
  const report =
    held.method === "POST" && held.url === GMAIL_SEND_TARGET
      ? inspectReportMessage(held.body)
      : null;
  const contentRevision =
    held.url && !p.resolved_multipart && !p.resolved_body_file
      ? inspectContentRevisionRequest({
          method: held.method,
          url: held.url,
          headers: held.headers ?? {},
          body: held.body,
        })
      : null;
  return heldStepResult({
    ...held,
    url: held.url ? recordedUrl(held.url, maskedQueryKeys) : held.url,
    request_meta: {
      ...metadata,
      extras: {
        ...held.request_meta?.extras,
        ...(proof ? { prepared_request_proof: proof } : {}),
        ...(review ? { prepared_request_review: review } : {}),
        ...(report ? { report_delivery_inspection: reportInspectionRecord(report) } : {}),
        ...(report?.ok ? { report_delivery_proposal: report.boundary } : {}),
        ...(contentRevision ? { content_revision_proposal: contentRevision } : {}),
      },
    },
  });
}

async function prepareHttp(d: RequestDispatch): Promise<Prepared> {
  const { p } = d;
  const target = await resolveTarget(d);
  if ("result" in target) return target;
  const baseUrl = target.base_url;
  const refusal = await policyHookRefusal(d, baseUrl, target.masked_query_keys);
  if (refusal) return { result: refusal };

  const registryRow = await endpointRegistryRow(d);
  const headers = d.parts.headers;
  const query = d.parts.query;
  const resolvedStepBody = d.parts.body;
  const effectiveBodySchema = (p.step.body_schema ??
    (registryRow?.request_schema as Record<string, unknown> | undefined) ??
    null) as Record<string, unknown> | null;
  const effectiveResponseSchema = (p.step.response_schema ??
    (registryRow?.response_schema as Record<string, unknown> | undefined) ??
    null) as Record<string, unknown> | null;
  const effectiveExpectedStatuses =
    p.step.expected_statuses && p.step.expected_statuses.length > 0
      ? p.step.expected_statuses
      : (registryRow?.expected_statuses ?? null);

  const idempotencyBase =
    requestIsReadOnly(d) ||
    isIdempotent(p.step.method) ||
    Object.keys(headers).some((name) => name.toLowerCase() === "idempotency-key")
      ? null
      : `${p.ctx.execution_id}:${p.ctx.step_row_id}`;
  const digest = requestDigest(headers, query, p.step.body, resolvedStepBody);
  const meta: RequestMeta = d.connector_resolution
    ? {
        driver: "http",
        url: recordedUrl(baseUrl, target.masked_query_keys),
        method: p.step.method ?? "GET",
        connector: d.connector_resolution,
        digest,
      }
    : {
        driver: "connectorless",
        url: recordedUrl(baseUrl, target.masked_query_keys),
        method: p.step.method ?? "GET",
        digest,
      };
  let heldRequestUrl = baseUrl.toString();
  let heldRequestBody: unknown = resolvedStepBody;
  if (p.step.pagination) {
    const previewStrategy = makeStrategy(p.step.pagination as PaginationSpec, {
      baseUrl,
      baseQuery: {},
    });
    const firstPage = previewStrategy.next(null, 0);
    heldRequestUrl = firstPage.url;
    heldRequestBody = materializePaginatedBody(resolvedStepBody, firstPage.body_parameters);
  }
  if (effectiveBodySchema && heldRequestBody !== undefined && heldRequestBody !== null) {
    const bodyErrs = checkRequired(heldRequestBody, effectiveBodySchema);
    if (bodyErrs.length > 0) {
      return {
        result: failedStep(d, {
          code: "request_body_schema_violation",
          message: bodyErrs.join("; "),
        }),
      };
    }
  }

  let multipartFormData: FormData | undefined;
  let preparedMultipart: Awaited<ReturnType<typeof prepareMultipartBody>> | undefined;
  if (p.resolved_multipart && p.resolved_multipart.length > 0) {
    multipartFormData = await buildMultipartBody(p.resolved_multipart);
    preparedMultipart = await prepareMultipartBody(multipartFormData);
  }
  const declared = p.step.boundary
    ? requestBoundary(p.step, d.state.activeConnector?.base_url ?? null, target.connector_query)
    : null;
  const runtimeDestination = p.step.boundary?.allowed_hosts !== undefined;
  if (runtimeDestination && !declared?.destination) {
    logger.warn({
      module: "execution",
      action: "request.destination_unbounded",
      msg: "runtime url step has no compilable allowed host list; nothing was sent",
      execution_id: p.ctx.execution_id,
      step_id: p.step.id,
    });
    return {
      result: failedStep(d, {
        code: "request_destination_unbounded",
        message:
          "This step takes its url from the run, but its `boundary.allowed_hosts` is not a pinned list of host names " +
          "for a url that is one whole `${input.*}` or `${item.*}` placeholder. Nothing was sent. Install the recipe " +
          "with its allowed hosts, or set `boundary.allowed_hosts` to the hosts this step may reach.",
      }),
    };
  }
  if (p.step.boundary) {
    const violation = declared
      ? requestBoundaryViolation(declared, {
          method: p.step.method ?? "GET",
          url: heldRequestUrl,
          headers: preparedMultipart ? multipartObservationHeaders(headers) : headers,
          body: (heldRequestBody ?? null) as MaterializedRequest["body"],
          ...(preparedMultipart ? preparedMultipart.observation : {}),
          ...(p.resolved_body_file ? { unsupported_body: true } : {}),
        })
      : null;
    if (violation?.kind === "destination") {
      logger.warn({
        module: "execution",
        action: "request.host_not_allowed",
        msg: "runtime url outside the allowed hosts; nothing was sent",
        execution_id: p.ctx.execution_id,
        step_id: p.step.id,
        issue: violation.issue,
        actual: violation.actual,
      });
      return {
        result: failedStep(d, {
          code: "request_host_not_allowed",
          message:
            `This request is outside the hosts its step allows: ${describeRequestBoundaryViolation(violation)}. ` +
            "Nothing was sent. Pass a url on one of these hosts, or add the host to `boundary.allowed_hosts` and have the change approved.",
        }),
      };
    }
    if (violation) {
      return {
        result: failedStep(d, {
          code: "request_outside_declared_boundary",
          message:
            `This request is outside the boundary its step declares: ${describeRequestBoundaryViolation(violation)}. ` +
            "Nothing was sent. Correct `boundary` on this step so it covers the largest request the " +
            "workflow's own limits allow, or tighten those limits; do not remove the boundary.",
        }),
      };
    }
  }

  if (
    d.state.holdThisStep &&
    p.step.side_effects !== "write" &&
    !p.step.pagination &&
    !p.resolved_multipart &&
    !p.resolved_body_file &&
    isDocumentedReadOperation({
      method: p.step.method ?? "GET",
      url: heldRequestUrl,
      headers,
      body: heldRequestBody as MaterializedRequest["body"],
    })
  )
    d.state.holdThisStep = false;
  if (p.ctx.hold_writes && !d.state.holdThisStep) {
    d.state.holdThisStep = await workflowRequestNeedsApproval(
      p.ctx.db,
      p.ctx.tenant_id,
      {
        workflow_id: p.ctx.workflow_id,
        connector_id: d.state.activeConnector?.id ?? p.step.connector_id ?? null,
        method: p.step.method ?? "GET",
        path: heldRequestUrl,
      },
      p.ctx.principal,
    );
  }
  if (d.state.holdThisStep) {
    return {
      result: heldHttpResult(d, idempotencyBase, preparedMultipart, target.masked_query_keys, {
        start: d.start,
        clock: d.clock,
        method: p.step.method ?? "GET",
        url: heldRequestUrl,
        headers,
        body: heldRequestBody ?? null,
        request_meta: { ...meta, extras: { ...(meta.extras ?? {}), held: true } },
      }),
    };
  }
  const ownedDelete = await claimDeclaredOwnedDelete(d, declared, heldRequestUrl);
  if (ownedDelete && "result" in ownedDelete) return ownedDelete;

  const exchange: HttpExchange = {
    d,
    base_url: baseUrl,
    headers,
    query,
    active_credential_id: target.active_credential_id,
    signed_jwt: target.signed_jwt,
    sigv4: target.sigv4,
    stored_credential_used: target.stored_credential_used,
    body_schema: effectiveBodySchema,
    response_schema: effectiveResponseSchema,
    expected_statuses: effectiveExpectedStatuses,
    retry_total: { value: 0 },
    retry_counter: { value: 0 },
    idempotency_base: idempotencyBase,
    last_idempotency_key: { value: null },
    digest,
    meta,
    held_body: heldRequestBody,
    multipart: multipartFormData,
    last_request: undefined,
    in_flight_checkpoint: null,
    paged_body_guard: declared ? pagedBodyGuard(declared) : null,
    masked_query_keys: target.masked_query_keys,
    before_dispatch: async () => undefined,
  };
  exchange.before_dispatch = httpBeforeDispatch(exchange);
  return ownedDelete ? { exchange, owned_delete: ownedDelete.claim } : { exchange };
}

function requestDigest(
  headers: Record<string, string>,
  query: Record<string, unknown>,
  bodyTemplate: unknown,
  resolvedBody: unknown,
): RequestDigest {
  const types = placeholderTypes(bodyTemplate, resolvedBody);
  const size = bodySizeBucket(bodyByteLength(resolvedBody));
  return {
    header_keys: Object.keys(headers).sort(),
    query_keys: Object.keys(query).sort(),
    body_kind:
      resolvedBody == null ? "none" : Array.isArray(resolvedBody) ? "array" : typeof resolvedBody,
    ...(Object.keys(types).length > 0 ? { placeholder_types: types } : {}),
    ...(size ? { body_size: size } : {}),
  };
}

function governanceCode(error: unknown): string | undefined {
  if (!(error instanceof RequestError)) return undefined;
  const reason = error.meta?.reason;
  return typeof reason === "string" && GOVERNANCE_REFUSALS.has(reason) ? reason : undefined;
}

async function httpFailure(x: HttpExchange, err: unknown): Promise<StepResult> {
  const { d } = x;
  const { p } = d;
  const duration_ms = d.clock.now() - d.start;
  if (x.in_flight_checkpoint) {
    try {
      await x.in_flight_checkpoint;
    } catch {}
  }
  const activeConnector = d.state.activeConnector;
  if (activeConnector) {
    await recordDriverOutcome(
      p.ctx.db,
      activeConnector,
      requestFailureEvidence(err, d.timeout_ctrl.signal.aborted && !p.ctx.signal.aborted),
      { started_at_ms: d.start, now_ms: d.clock.now(), rate_limit: requestRateLimit(err) },
    );
  }
  if (
    activeConnector &&
    err instanceof RequestError &&
    err.cause_kind === "http_4xx" &&
    err.status === 401
  ) {
    await flagConnectorAuthFailure(p.ctx.db, activeConnector, {
      reason: "request rejected the credential (401)",
      workflow_id: p.ctx.workflow_id ?? null,
    });
  }
  if (
    activeConnector &&
    (activeConnector.health_state !== "needs_update" ||
      activeConnector.health_error_code === "endpoint_deprecated") &&
    err instanceof RequestError &&
    err.cause_kind === "http_4xx" &&
    err.status === 410
  ) {
    const hint = (err.meta?.health_hint ?? null) as {
      suggestion?: string;
      deprecation?: { deprecated: string; sunset: string | null; successor_uri: string | null };
    } | null;
    await flagConnectorContractFailure(p.ctx.db, activeConnector, {
      error_code: "endpoint_removed",
      endpoint_key: endpointKey(p.step),
      reason:
        hint?.suggestion ?? "request returned 410 Gone — the vendor removed this endpoint/path",
      deprecation: hint?.deprecation ?? null,
      workflow_id: p.ctx.workflow_id ?? null,
    });
  }
  const timedOut = {
    status: "timed_out" as const,
    retry_count: x.retry_counter.value,
    duration_ms,
    error: { code: "step_timeout", message: `request exceeded ${d.timeout_ms}ms` },
    request_meta: x.meta,
  };
  if (err instanceof RequestError && err.cause_kind === "abort") {
    if (d.timeout_ctrl.signal.aborted && !p.ctx.signal.aborted) return timedOut;
    return {
      status: "aborted",
      retry_count: x.retry_counter.value,
      duration_ms,
      error: { code: "aborted", message: "execution aborted" },
      request_meta: x.meta,
    };
  }
  if (err instanceof RequestError && err.cause_kind === "timeout") return timedOut;
  return {
    status: "failed",
    retry_count: x.retry_counter.value,
    duration_ms,
    error: buildStepErrorDetail({
      code: governanceCode(err) ?? (err instanceof RequestError ? err.cause_kind : "request_error"),
      err,
      request_meta: x.meta,
    }),
    request_meta: x.meta,
  };
}

async function runHttp(d: RequestDispatch, paged: boolean): Promise<StepResult> {
  const prepared = await prepareHttp(d);
  if ("result" in prepared) return prepared.result;
  const x = prepared.exchange;
  const result = await (paged ? runHttpPages(x) : runHttpSinglePage(x)).catch((err: unknown) =>
    httpFailure(x, err),
  );
  if (prepared.owned_delete)
    await settleClaimedOwnedDelete(
      prepared.owned_delete,
      d.p.ctx.db,
      redactKnownValues(result, d.own_credentials),
    );
  return result;
}

export const httpRequestDriver: RequestStepDriver & { readonly kind: "http" } = {
  kind: "http",
  capabilities: {
    retry: "http_status",
    pagination: "http_strategy",
    response_filters: "page",
    circuit_close: "success",
    step_timer: true,
    owns_setup_errors: true,
    failure_code: "request_error",
  },
  retryPolicy: resolveRetryPolicy,
  classifySideEffects: (step, method, baseUrl) =>
    classifyRequestStepSideEffects(step, "http", method, baseUrl),
  execute: (d) => runHttp(d, false),
  paginate: (d) => runHttp(d, true),
};
