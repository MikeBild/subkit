import type { Executor } from "../../db/client.ts";
import { auditAwait } from "../audit.ts";
import { AuditAction, type AuditActorType } from "../types.ts";
import type { RecordedEntry } from "./types.ts";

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
  executor?: Executor,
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
