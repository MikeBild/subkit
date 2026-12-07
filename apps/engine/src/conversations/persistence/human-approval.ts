import { and, eq, gt, isNull, or } from "drizzle-orm";
import { type Executor, toolApprovalRules, workflowExecutionAuthorities } from "../../db/index.ts";
import {
  type ConfirmedBoundary,
  type CoveringRule,
  type DeclaredEffect,
  decideHumanApproval,
  declaredEffectsOf,
  type HumanApprovalDecision,
  RULE_TOOL,
} from "../approval-rules/core/human-approval.ts";
import { ruleRefusal } from "../approval-rules/scope.ts";

export async function requiresHumanApproval(
  db: Executor,
  input: {
    readonly tenant_id: string;
    readonly user_id: string | null;
    readonly workflow_id: string | null;
    readonly workflow_slug: string | null;
    readonly environment: "dev" | "prod";
    readonly effects: readonly DeclaredEffect[];
    readonly now?: Date;
  },
): Promise<HumanApprovalDecision> {
  const now = input.now ?? new Date();
  let rule: CoveringRule | null = null;
  if (input.user_id && input.workflow_slug) {
    const rows = await db
      .select()
      .from(toolApprovalRules)
      .where(
        and(
          eq(toolApprovalRules.tenant_id, input.tenant_id),
          eq(toolApprovalRules.user_id, input.user_id),
          eq(toolApprovalRules.tool, RULE_TOOL),
          eq(toolApprovalRules.state, "active"),
        ),
      )
      .limit(50);
    const match = rows.find(
      (row) =>
        row.scope.target === input.workflow_slug &&
        ruleRefusal(row, { hash: null, given: false }, now) === null,
    );
    if (match) rule = { rule_id: match.id };
  }
  const confirmed: ConfirmedBoundary[] = [];
  if (input.workflow_id) {
    const authorities = await db
      .select({
        id: workflowExecutionAuthorities.id,
        approved_manifest: workflowExecutionAuthorities.approved_manifest,
      })
      .from(workflowExecutionAuthorities)
      .where(
        and(
          eq(workflowExecutionAuthorities.tenant_id, input.tenant_id),
          eq(workflowExecutionAuthorities.workflow_id, input.workflow_id),
          eq(workflowExecutionAuthorities.execution_environment, input.environment),
          isNull(workflowExecutionAuthorities.revoked_at),
          or(
            isNull(workflowExecutionAuthorities.valid_until),
            gt(workflowExecutionAuthorities.valid_until, now),
          ),
        ),
      )
      .limit(20);
    for (const authority of authorities) {
      const effects = declaredEffectsOf(authority.approved_manifest);
      if (effects) confirmed.push({ authority_id: authority.id, effects });
    }
  }
  return decideHumanApproval({ effects: input.effects, rule, confirmed });
}
