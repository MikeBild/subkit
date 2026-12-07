export interface ApprovalRuleTarget {
  readonly area: string;
  readonly connector_id: string | null;
  readonly operation: string | null;
}

export interface ApprovalRule extends ApprovalRuleTarget {
  readonly mode: "ask" | "allow";
}

export interface DeclaredEffect extends ApprovalRuleTarget {
  readonly write: boolean;
}

export interface ApprovalRulePolicy {
  readonly revision: number;
  readonly rules: readonly ApprovalRule[];
}

export type ApprovalRuleMatch =
  | { readonly covered: true; readonly rule_ids: readonly string[]; readonly revision: number }
  | {
      readonly covered: false;
      readonly reason: "no_writes" | "uncovered_write" | "ask_rule" | "undeclared_effect";
    };

export type HumanApprovalReason = "read_only" | "rule" | "none";

export interface HumanApprovalDecision {
  readonly required: boolean;
  readonly reason: HumanApprovalReason;
  readonly rule_ids?: readonly string[];
  readonly revision?: number;
}

export function approvalRuleId(rule: ApprovalRuleTarget): string {
  return [rule.area, rule.connector_id ?? "*", rule.operation ?? "*"].join("|");
}

function sameTarget(a: ApprovalRuleTarget, b: ApprovalRuleTarget): boolean {
  return a.area === b.area && a.connector_id === b.connector_id && a.operation === b.operation;
}

export function governingRule<R extends ApprovalRule>(
  rules: readonly R[],
  target: ApprovalRuleTarget,
): R | null {
  for (const scope of [
    target,
    { ...target, operation: null },
    { ...target, connector_id: null, operation: null },
    { area: "workspace", connector_id: null, operation: null },
  ]) {
    const rule = rules.find((candidate) => sameTarget(candidate, scope));
    if (rule) return rule;
  }
  return null;
}

export function matchApprovalRule(
  policy: ApprovalRulePolicy,
  effects: readonly (DeclaredEffect | null)[],
): ApprovalRuleMatch {
  if (effects.some((effect) => effect === null))
    return { covered: false, reason: "undeclared_effect" };
  const declared = effects as readonly DeclaredEffect[];
  for (const effect of declared) {
    if (governingRule(policy.rules, effect)?.mode === "ask")
      return { covered: false, reason: "ask_rule" };
  }
  const writes = declared.filter((effect) => effect.write);
  if (writes.length === 0) return { covered: false, reason: "no_writes" };
  const ids = new Set<string>();
  for (const effect of writes) {
    const rule = governingRule(policy.rules, effect);
    if (rule?.mode !== "allow") return { covered: false, reason: "uncovered_write" };
    ids.add(approvalRuleId(rule));
  }
  return { covered: true, rule_ids: [...ids].sort(), revision: policy.revision };
}

export function requiresHumanApproval(input: {
  readonly effects: readonly (DeclaredEffect | null)[];
  readonly policy: ApprovalRulePolicy;
  readonly personal_ask_first: boolean;
}): HumanApprovalDecision {
  const match = matchApprovalRule(input.policy, input.effects);
  if (match.covered) {
    return input.personal_ask_first
      ? { required: true, reason: "none" }
      : { required: false, reason: "rule", rule_ids: match.rule_ids, revision: match.revision };
  }
  if (match.reason === "no_writes") return { required: false, reason: "read_only" };
  return { required: true, reason: "none" };
}
