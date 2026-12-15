import type { ResolvedPrincipal } from "../../auth/index.ts";
import type { workflowReviewReceipts } from "../../db/index.ts";
import {
  type ReviewConfirmationSource,
  type WorkflowReviewReceipt,
  WorkflowReviewReceiptSchema,
} from "../../workflows/index.ts";
import { isRecord } from "./workflow-review-run.ts";

export function receiptView(
  row: typeof workflowReviewReceipts.$inferSelect,
): WorkflowReviewReceipt {
  const s = row.snapshot as Record<string, unknown>;
  return WorkflowReviewReceiptSchema.parse({
    receipt_id: row.id,
    status: row.status,
    snapshot_digest: row.snapshot_digest,
    expires_at: row.expires_at.toISOString(),
    workflow_name: s.workflow_name,
    workflow_slug: s.workflow_slug,
    reviewed_version_number: s.reviewed_version_number,
    environment: s.environment,
    description: s.description,
    checks: s.checks,
    ...(Array.isArray(s.scrape_findings) ? { scrape_findings: s.scrape_findings } : {}),
    effects: s.effects,
    affected_triggers: s.affected_triggers,
    actions: s.actions,
    suggested_actions: s.suggested_actions,
    run_input_available: isRecord(s.run_input),
    environment_blocks: Array.isArray(s.environment_blocks) ? s.environment_blocks : [],
    public_connectors_to_promote: Array.isArray(s.public_connectors_to_promote)
      ? s.public_connectors_to_promote
      : [],
    approval: isRecord(s.approval) ? s.approval : { required: true, reason: "none" },
    result:
      row.status === "completed" && row.workflow_id
        ? {
            workflow_id: row.workflow_id,
            authority_id: row.authority_id,
            schedule_id: row.schedule_id,
            saved: true,
            activated: row.authority_id !== null,
            granted: row.authority_id !== null,
            pair_request_id: typeof s.pair_request_id === "string" ? s.pair_request_id : null,
            approval_source:
              s.approval_source === "click" ||
              s.approval_source === "typed" ||
              s.approval_source === "rule"
                ? s.approval_source
                : null,
            approval_rule: ruleCoverOf(s.approval_rule),
            run: isRecord(s.run) ? s.run : null,
          }
        : null,
  });
}

export interface ApprovalRuleCover {
  ids: string[];
  revision: number;
  name: string;
}

function ruleCoverOf(value: unknown): ApprovalRuleCover | null {
  if (!isRecord(value) || typeof value.name !== "string" || typeof value.revision !== "number")
    return null;
  const ids = Array.isArray(value.ids)
    ? value.ids.filter((id): id is string => typeof id === "string")
    : [];
  return ids.length > 0 ? { ids, revision: value.revision, name: value.name } : null;
}

export function sameRuleCover(
  decision: { rule_ids?: readonly string[]; revision?: number },
  cover: ApprovalRuleCover,
): boolean {
  return (
    decision.revision === cover.revision &&
    JSON.stringify([...(decision.rule_ids ?? [])].sort()) === JSON.stringify([...cover.ids].sort())
  );
}

export interface ReviewSession {
  session_id: string;
  tenant_id: string;
  user_id: string;
}

export function principalReviewSession(
  principal: ResolvedPrincipal | null | undefined,
): ReviewSession | null {
  if (principal?.kind !== "user" || typeof principal.session_id !== "string") return null;
  return {
    session_id: principal.session_id,
    tenant_id: principal.tenant_id,
    user_id: principal.id,
  };
}

export interface ConfirmedReviewInput {
  expected_snapshot_digest: string;
  save_only?: boolean | undefined;
  start_run?: boolean | undefined;
  approval_source: ReviewConfirmationSource;
  approval_rule?: ApprovalRuleCover | null;
}
