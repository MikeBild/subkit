import { remoteSupportStatus } from "@shared/i18n/support-status.ts";
import type { ResolvedPrincipal } from "../../auth/index.ts";
import type { Db } from "../../db/index.ts";
import { completedRun, createRunWorkflow } from "../../execution/index.ts";
import { workflowExecutionEnvironment, workflowRunAuthority } from "../../workflows/index.ts";
import { exportSupportDiagnostics } from "../diagnostic-export.ts";
import { installedWorkflowRow } from "./persistence/support-rows.ts";

export const SUPPORT_RELAY = "subkit-support";
export const SUPPORT_SEND_WORKFLOW = "subkit-support-send";
export const SUPPORT_READ_WORKFLOW = "subkit-support-read";

export class SupportRelayError extends Error {
  constructor(
    readonly code: "support_relay_refused" | "support_relay_failed",
    message: string,
  ) {
    super(message);
    this.name = "SupportRelayError";
  }
}

interface InstalledWorkflow {
  readonly id: string;
  readonly slug: string;
  readonly version_id: string;
}

export async function installedSupportWorkflow(
  db: Db,
  tenant_id: string,
  slug: typeof SUPPORT_SEND_WORKFLOW | typeof SUPPORT_READ_WORKFLOW,
): Promise<InstalledWorkflow | null> {
  const row = await installedWorkflowRow(db, tenant_id, slug);
  return row ? { ...row, slug } : null;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export interface SupportRelayReadiness {
  readonly workflow_id: string;
  readonly ready: boolean;
}

export async function supportRelayReadiness(
  db: Db,
  tenant_id: string,
): Promise<SupportRelayReadiness | null> {
  const send = await installedSupportWorkflow(db, tenant_id, SUPPORT_SEND_WORKFLOW);
  if (!send) return null;
  const environment = await workflowExecutionEnvironment(db, tenant_id, send.id);
  const authority = await workflowRunAuthority(db, {
    tenant_id,
    id: send.id,
    lifecycle: "active",
    current_version_id: send.version_id,
  });
  return { workflow_id: send.id, ready: authority[environment] === "live_run_allowed" };
}

export async function runSupportWorkflow(
  db: Db,
  principal: ResolvedPrincipal,
  workflow: InstalledWorkflow,
  input: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const useCase = createRunWorkflow({ db });
  const grant = await useCase.authorize({
    principal,
    workflow_id: workflow.id,
    workflow_slug: workflow.slug,
    via: "chat",
  });
  if (grant.kind === "rejected")
    throw new SupportRelayError("support_relay_refused", grant.message);
  const run = useCase.runWorkflow({
    principal,
    workflow_id: workflow.id,
    workflow_version_id: workflow.version_id,
    execution_environment: await workflowExecutionEnvironment(db, principal.tenant_id, workflow.id),
    request_source: "chat",
    input,
    authorization: { kind: "granted", workflow_permission: grant.workflow_permission },
    audit_extra: { via: "support_relay" },
    dispatch: { mode: "inline", trace_id: null },
  });
  let completed: ReturnType<typeof completedRun>;
  try {
    completed = completedRun(await run);
  } catch (error) {
    throw new SupportRelayError(
      "support_relay_failed",
      error instanceof Error ? error.message : String(error),
    );
  }
  const { admitted, result } = completed;
  if (admitted.hold_writes && workflow.slug === SUPPORT_SEND_WORKFLOW)
    throw new SupportRelayError(
      "support_relay_refused",
      `${workflow.slug} has no approval to send in this workspace yet. Approve it under Workflows.`,
    );
  if (result.status !== "succeeded")
    throw new SupportRelayError(
      "support_relay_failed",
      `${workflow.slug} ended with status ${result.status}.`,
    );
  return record(result.output);
}

export interface RelayedSupportRequest {
  readonly relay: typeof SUPPORT_RELAY;
  readonly remote_id: string | null;
  readonly remote_number: number;
  readonly remote_url: string | null;
  readonly requester_id: string;
}

export async function relaySupportRequest(
  db: Db,
  p: {
    tenant_id: string;
    conversation_id: string;
    card_id: string;
    principal: ResolvedPrincipal;
    problem: string;
    report: { context: Readonly<Record<string, string>>; diagnostics: unknown };
    now: Date;
  },
): Promise<RelayedSupportRequest | null> {
  if (p.principal.kind !== "user") return null;
  const send = await installedSupportWorkflow(db, p.tenant_id, SUPPORT_SEND_WORKFLOW);
  if (!send) return null;
  const { parts, manifest, engine_version } = await exportSupportDiagnostics(
    { db, tenant_id: p.tenant_id, conversation_id: p.conversation_id, principal: p.principal },
    {
      name: "support_report",
      data: { problem: p.problem, context: p.report.context, diagnostics: p.report.diagnostics },
    },
    p.now,
  );
  const context = Object.entries(p.report.context).map(([key, value]) => `${key}: ${value}`);
  const output = await runSupportWorkflow(db, p.principal, send, {
    title: p.problem.slice(0, 200),
    description: [p.problem, ...(context.length ? ["", ...context] : [])].join("\n"),
    engine_version,
    idempotency_key: `chat-support-${p.card_id}`,
    parts,
    manifest,
  });
  const number = output.number;
  if (typeof number !== "number" || !Number.isInteger(number) || number < 1)
    throw new SupportRelayError(
      "support_relay_failed",
      `${SUPPORT_SEND_WORKFLOW} returned no request number.`,
    );
  return {
    relay: SUPPORT_RELAY,
    remote_id: typeof output.id === "string" ? output.id : null,
    remote_number: number,
    remote_url: typeof output.url === "string" ? output.url : null,
    requester_id: p.principal.id,
  };
}

export { remoteSupportStatus };
