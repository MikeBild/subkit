import { AuditAction, auditAwait, recordRuleDecision } from "../../audit/index.ts";
import type { Db } from "../../db/index.ts";
import type { FileActor } from "../../files/index.ts";
import { resolveFileEgress } from "../../identity/index.ts";
import { requestApproval } from "../../tools/index.ts";
import { HttpError } from "../errors.ts";

const EXTERNAL_SOURCES = new Set(["api_key", "mcp_oauth", "token_exchange"]);

export async function guardFileEgress(db: Db, actor: FileActor, fileId: string): Promise<void> {
  const principal = actor.principal;
  if (!EXTERNAL_SOURCES.has(principal.auth_source?.kind ?? "")) return;
  const egress = await resolveFileEgress(db, principal.tenant_id, fileId);
  const ruleId = egress.rule_id ?? "egress|workspace|*|*";
  if (egress.mode === "allow") {
    await auditAwait(
      {
        tenant_id: principal.tenant_id,
        actor_id: principal.id,
        actor_type: principal.kind,
        action: AuditAction.TOOL_POLICY_CONFIRMATION_SKIPPED,
        resource_type: "file",
        resource_id: fileId,
        result: "success",
        metadata: { class: "egress", rule_id: ruleId, actor: principal.id, tool: "read_file" },
      },
      db,
    );
    if (egress.rule_id)
      await recordRuleDecision(
        {
          tenant_id: principal.tenant_id,
          actor_id: principal.id,
          actor_type: principal.kind,
          rule_id: egress.rule_id,
          outcome: "allowed",
        },
        db,
      );
    return;
  }
  const reason = {
    class: "egress" as const,
    rule_id: ruleId,
    scope: egress.scope,
    change_url: `/cockpit/settings?area=rules&rule_id=${encodeURIComponent(ruleId)}`,
  };
  const approvalId = crypto.randomUUID();
  const requested = await requestApproval({
    db,
    principal,
    approval_id: approvalId,
    tool: "read_file",
    surface: "mcp",
    via: "api",
    reason: egress.reason,
    confirmation_reason: reason,
    execution_mode: null,
    args: { file: `fid_${fileId}` },
  });
  throw new HttpError(409, "approval_required", "A person must approve this external request.", {
    details: {
      needs_confirm: true,
      reason,
      approval_id: approvalId,
      approval_url: requested.approval_url,
    },
  });
}
