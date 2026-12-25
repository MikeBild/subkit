import { AuditAction, auditAwait } from "../audit/index.ts";
import type { ResolvedPrincipal } from "../auth/index.ts";
import type { Executor } from "../db/index.ts";
import { activateReviewedDraft } from "./activate-reviewed-draft.ts";
import { approvalWouldCarry, carryApprovalsForward } from "./authority-inheritance.ts";
import { workflowJsonDigest } from "./canonical-json.ts";
import { holdsLiveProductionAuthority, readVersionRow } from "./persistence/unchanged-version.ts";
import { readStoredDefinition } from "./stored-definition.ts";
import { triggerOf } from "./trigger-bindings.ts";
import { lockWorkflowForVersionWrite } from "./version-write-lock.ts";

export const UNCHANGED_EFFECTS_REASON = "effects_unchanged";

export type UnchangedVersionRefusal =
  | "not_active"
  | "nothing_changed"
  | "trigger_changed"
  | "effects_grow"
  | "not_carried";

export type UnchangedVersionOutcome =
  | { ok: true; version: number }
  | { ok: false; reason: UnchangedVersionRefusal };

export function sameTrigger(previous: unknown, next: unknown): boolean {
  const before = readStoredDefinition(previous);
  const after = readStoredDefinition(next);
  if (before.invalid || after.invalid) return false;
  return (
    workflowJsonDigest(triggerOf(before.definition)) ===
    workflowJsonDigest(triggerOf(after.definition))
  );
}

export async function lockActiveWorkflowHead(tx: Executor, tenant_id: string, workflow_id: string) {
  const locked = await lockWorkflowForVersionWrite(tx, tenant_id, workflow_id);
  if (locked?.lifecycle !== "active" || !locked.current_version_id) return null;
  return {
    current_version_id: locked.current_version_id,
    draft_version_id: locked.draft_version_id,
  };
}

export async function activateUnchangedVersion(
  tx: Executor,
  input: {
    tenant_id: string;
    workflow_id: string;
    previous_version_id: string;
    workflow_version_id: string;
    principal: ResolvedPrincipal;
    conversation_id: string;
  },
): Promise<UnchangedVersionOutcome> {
  const { tenant_id, workflow_id, previous_version_id, workflow_version_id, principal } = input;
  if (workflow_version_id === previous_version_id) return { ok: false, reason: "nothing_changed" };
  const [before, after] = await Promise.all([
    readVersionRow(tx, tenant_id, previous_version_id),
    readVersionRow(tx, tenant_id, workflow_version_id),
  ]);
  if (!before || !after || !sameTrigger(before.dag, after.dag))
    return { ok: false, reason: "trigger_changed" };
  const carries = await approvalWouldCarry(tx, {
    tenant_id,
    workflow_id,
    version_id: workflow_version_id,
    execution_environment: "prod",
  });
  if (!carries) return { ok: false, reason: "effects_grow" };
  const workflow = await lockWorkflowForVersionWrite(tx, tenant_id, workflow_id);
  if (workflow?.lifecycle !== "active" || workflow.current_version_id !== previous_version_id)
    return { ok: false, reason: "not_active" };
  await activateReviewedDraft(
    tx,
    workflow,
    workflow_version_id,
    previous_version_id,
    principal.id,
    false,
    { manifestDigestMatches: true },
    principal.kind,
  );
  await carryApprovalsForward(tx, {
    tenant_id,
    workflow_id,
    from_version_id: previous_version_id,
    to_version_id: workflow_version_id,
    actor_id: principal.id,
    actor_type: principal.kind,
  });
  if (!(await holdsLiveProductionAuthority(tx, tenant_id, workflow_version_id)))
    return { ok: false, reason: "not_carried" };
  await auditAwait(
    {
      tenant_id,
      actor_type: principal.kind,
      actor_id: principal.id,
      action: AuditAction.WORKFLOW_UPDATED,
      resource_type: "workflow",
      resource_id: workflow_id,
      result: "success",
      reason: UNCHANGED_EFFECTS_REASON,
      metadata: {
        operation: "activate_unchanged_revision",
        reason: UNCHANGED_EFFECTS_REASON,
        previous_version_id,
        workflow_version_id,
        version: after.version,
        conversation_id: input.conversation_id,
      },
    },
    tx,
  );
  return { ok: true, version: after.version };
}
