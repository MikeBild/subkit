import { auditAwait } from "../audit.ts";
import { AuditAction, type AuditActorType } from "../types.ts";
import type { RecordedEntry, RecorderBase } from "./types.ts";

export type RuleOutcome = "held" | "allowed";

export interface RecordRuleDecisionParams {
  readonly tenant_id: string;
  readonly actor_id: string;
  readonly actor_type: AuditActorType;
  readonly rule_id: string;
  readonly outcome: RuleOutcome;
}

export async function recordRuleDecision(
  p: RecordRuleDecisionParams,
  executor?: RecorderBase["executor"],
): Promise<RecordedEntry> {
  return auditAwait(
    {
      tenant_id: p.tenant_id,
      actor_id: p.actor_id,
      actor_type: p.actor_type,
      action: AuditAction.WORKSPACE_APPROVAL_RULE_DECIDED,
      resource_type: "approval_rule",
      resource_id: p.rule_id,
      result: "success",
      metadata: { rule_id: p.rule_id, outcome: p.outcome },
    },
    executor,
  );
}

const WORKSPACE_RULE_CLASSES = new Set(["egress", "read", "write"]);

export function heldRuleId(
  reason: { readonly class: string; readonly rule_id: string } | undefined,
): string | null {
  if (!reason || !WORKSPACE_RULE_CLASSES.has(reason.class) || !reason.rule_id) return null;
  return reason.rule_id;
}

export async function recordHeldRule(
  executor: RecorderBase["executor"],
  principal: { readonly tenant_id: string; readonly id: string; readonly kind: string },
  reason: { readonly class: string; readonly rule_id: string } | undefined,
): Promise<void> {
  const rule_id = heldRuleId(reason);
  if (!rule_id) return;
  await recordRuleDecision(
    {
      tenant_id: principal.tenant_id,
      actor_id: principal.id,
      actor_type: principal.kind === "user" ? "user" : "system_account",
      rule_id,
      outcome: "held",
    },
    executor,
  );
}
