import { createHash } from "node:crypto";
import { retryAfterHeaderMs } from "@shared/backoff.ts";
import { normalizeAuditActorId } from "../../../../audit/audit.ts";
import type { AuditActorType } from "../../../../audit/types.ts";
import type { ResolvedPrincipal } from "../../../../auth/types.ts";
import {
  clearRateLimitHealth,
  persistCircuitState,
  recordCircuitFailure,
} from "../../../../connectors/circuit-breaker.ts";
import type {
  RequestDispatchPolicy,
  ResolvedConnectorCredential,
} from "../../../../connectors/drivers/http.ts";
import type { Driver } from "../../../../connectors/drivers/port.ts";
import { EgressBlockedError, RobotsDisallowedError } from "../../../../connectors/egress-guard.ts";
import type { getConnectorForEnvironment } from "../../../../connectors/service.ts";
import type { CredentialUseSnapshot } from "../../../../credentials/index.ts";
import type { Db } from "../../../../db/client.ts";
import type { ResolvedFile } from "../../../../files/resolver.ts";
import type {
  resolvePlaceholders,
  resolveStringPlaceholders,
} from "../../../../llm/substitution/resolver.ts";
import type { RequestStep } from "../../../../workflows/types.ts";
import { resolveExecutionCallerActor } from "../../../caller-origin.ts";
import type { Clock } from "../../../clock.ts";
import {
  type MaterializedRequest,
  preparedOperationProof,
  preparedOperationReview,
} from "../../../prepared-request.ts";
import type {
  ConnectorResolutionSummary,
  OperationAdmission,
  OperationCredential,
  PreparedOperation,
  RequestAuthoritySnapshot,
  RequestMeta,
  StepErrorDetail,
  StepResult,
  StepRunContext,
} from "../../../types.ts";
import { buildStepErrorDetail } from "../../error-detail.ts";
import type { ConnectorEvidence } from "../circuit-evidence.ts";
import type { rateLimitDeadline } from "../rate-limit.ts";
import { type HeldStepResultParams, heldStepResult } from "../side-effects.ts";

export interface ResolvedMultipartPart {
  name: string;
  file?: ResolvedFile;
  value?: string;
  filename?: string;
  content_type?: string;
}

export interface RunRequestStepParams {
  ctx: StepRunContext;
  step: RequestStep;
  scope: Record<string, unknown>;
  resolved_multipart?: ResolvedMultipartPart[];
  resolved_body_file?: ResolvedFile;
}

export type RequestConnector = NonNullable<Awaited<ReturnType<typeof getConnectorForEnvironment>>>;

export type CredentialSnapshot = Pick<
  ResolvedConnectorCredential,
  "credential_id" | "credential_revision" | "connection_authority" | "credential_snapshot"
>;

type PlaceholderResult = Awaited<ReturnType<typeof resolveStringPlaceholders>>;
type ValueResult = Awaited<ReturnType<typeof resolvePlaceholders>>;
export type ResolverContext = Parameters<typeof resolveStringPlaceholders>[1];

export interface DispatchState {
  activeConnector: RequestConnector | null;
  credentialSnapshot: CredentialSnapshot;
  configurationDigest: string;
  holdThisStep: boolean;
}

export interface ResolvedRequestParts {
  path: string | null;
  url: string | null;
  step_headers: Record<string, string>;
  headers: Record<string, string>;
  query: Record<string, string | number | boolean>;
  body: unknown;
  s3_key: string | undefined;
  s3_prefix: string | undefined;
  sftp_path: string | undefined;
  sql_params: unknown[] | undefined;
  sql_also_params: unknown[][] | undefined;
  mcp_target: PlaceholderResult | null;
  mcp_arguments: ValueResult | null;
}

export interface RequestDispatch {
  p: RunRequestStepParams;
  clock: Clock;
  start: number;
  signal: AbortSignal;
  timeout_ms: number;
  timeout_ctrl: AbortController;
  max_attempts: number;
  rate_limit: ReturnType<typeof rateLimitDeadline>;
  resolver: ResolverContext;
  connector: RequestConnector | null;
  connector_resolution: ConnectorResolutionSummary | null;
  parts: ResolvedRequestParts;
  state: DispatchState;
  own_credentials: string[];
  own_connector: RequestConnector | null;
  authority_snapshot: (credential?: CredentialSnapshot) => RequestAuthoritySnapshot;
  before_dispatch: (
    credential?: CredentialSnapshot,
    request?: MaterializedRequest,
    operation?: OperationAdmission,
  ) => Promise<RequestDispatchPolicy | undefined>;
  connector_credential: () => Promise<OperationCredential>;
  persist_credential_use: (snapshot?: CredentialUseSnapshot) => Promise<void>;
  record_effect: (effect: "read" | "write") => void;
}

export type RequestStepDriver = Driver<RequestDispatch, StepResult, RequestStep>;

export function elapsed(d: Pick<RequestDispatch, "clock" | "start">): number {
  return d.clock.now() - d.start;
}

export function failedStep(
  d: Pick<RequestDispatch, "clock" | "start">,
  error: StepErrorDetail,
  extra: Partial<StepResult> = {},
): StepResult {
  return {
    status: "failed",
    retry_count: 0,
    duration_ms: elapsed(d),
    error,
    ...extra,
  };
}

export function requestEgressActor(
  principal: Pick<ResolvedPrincipal, "kind" | "id"> | null | undefined,
  run?: { actor_type: AuditActorType; actor_id: string | null },
): { actor_type: AuditActorType; actor_id: string | null } {
  if (!principal) return run ?? { actor_type: "unknown", actor_id: null };
  return {
    actor_type: principal.kind,
    actor_id: normalizeAuditActorId(principal.id),
  };
}

export function egressScope(d: Pick<RequestDispatch, "p">): {
  executor: Db;
  tenant_id: string;
  actor_type: AuditActorType;
  actor_id: string | null;
  source: "execution";
  execution_id: string;
  workflow_id: string;
  step_id: string;
} {
  return {
    executor: d.p.ctx.db,
    tenant_id: d.p.ctx.tenant_id,
    ...requestEgressActor(
      d.p.ctx.principal,
      resolveExecutionCallerActor(
        d.p.ctx.tenant_id,
        d.p.ctx.caller_context ?? null,
        d.p.ctx.caller_origin,
      ),
    ),
    source: "execution",
    execution_id: d.p.ctx.execution_id,
    workflow_id: d.p.ctx.workflow_id,
    step_id: d.p.step.id,
  };
}

export interface DriverObservation {
  readonly started_at_ms: number;
  readonly now_ms: number;
  readonly rate_limit?: { readonly retry_after: string | null } | null;
}

export async function recordDriverOutcome(
  db: Db,
  connector: {
    tenant_id: string;
    id: string;
    slug?: string;
    circuit_state: string;
    circuit_failure_count: number;
    health_error_code?: string | null;
  },
  evidence: ConnectorEvidence,
  observation?: DriverObservation,
): Promise<void> {
  if (evidence === "unavailable") {
    await recordCircuitFailure(
      db,
      connector,
      observation
        ? {
            started_at_ms: observation.started_at_ms,
            now_ms: observation.now_ms,
            rate_limited: observation.rate_limit != null,
            retry_after_ms: retryAfterHeaderMs(
              observation.rate_limit?.retry_after ?? null,
              observation.now_ms,
            ),
          }
        : undefined,
    );
    return;
  }
  if (evidence === "none") return;
  if (connector.circuit_state !== "half-open" && connector.circuit_failure_count === 0) return;
  await persistCircuitState(db, connector, { circuit_state: "closed", circuit_failure_count: 0 });
  if (connector.slug !== undefined)
    await clearRateLimitHealth(db, { ...connector, slug: connector.slug });
}

export function setupFailure(
  d: Pick<RequestDispatch, "clock" | "start">,
  err: unknown,
): StepResult {
  const code =
    err instanceof RobotsDisallowedError
      ? "robots_disallowed"
      : err instanceof EgressBlockedError
        ? "egress_blocked"
        : "request_setup_error";
  return failedStep(d, buildStepErrorDetail({ code, err }));
}

export function requireConnector(d: Pick<RequestDispatch, "connector">): RequestConnector {
  if (!d.connector) throw new Error("request driver requires a resolved connector");
  return d.connector;
}

export async function admitOperation(
  d: RequestDispatch,
  effect: PreparedOperation,
  used?: Omit<OperationCredential, "connection_authority"> &
    Partial<Pick<OperationCredential, "connection_authority">>,
): Promise<OperationAdmission> {
  return {
    effect,
    credential: used
      ? {
          credential_id: used.credential_id,
          credential_revision: used.credential_revision,
          connection_authority: used.connection_authority ?? null,
        }
      : await d.connector_credential(),
  };
}

export async function heldOperationResult(
  d: RequestDispatch,
  effect: PreparedOperation,
  held: Omit<HeldStepResultParams, "start" | "clock" | "request_meta">,
  meta: RequestMeta,
): Promise<StepResult> {
  const { credential } = await admitOperation(d, effect);
  const proof = preparedOperationProof(
    d.p.ctx.tenant_id,
    { ...d.authority_snapshot(), ...credential },
    effect,
  );
  return heldStepResult({
    ...held,
    start: d.start,
    clock: d.clock,
    request_meta: {
      ...meta,
      extras: {
        ...meta.extras,
        ...(proof
          ? {
              prepared_request_proof: proof,
              prepared_request_review: preparedOperationReview(effect),
            }
          : {}),
      },
    },
  });
}

export function payloadFacts(body: string | Uint8Array | null | undefined): {
  body: { text?: string; size_bytes: number; sha256: string } | null;
} {
  if (body === null || body === undefined) return { body: null };
  const bytes = typeof body === "string" ? Buffer.from(body, "utf8") : body;
  return {
    body: {
      ...(typeof body === "string" ? { text: body } : {}),
      size_bytes: bytes.byteLength,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    },
  };
}
