export interface ApprovalRuleTarget {
  readonly class?: "egress" | undefined;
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

export type HumanApprovalReason = "read_only" | "rule" | "confirmed" | "none";

export interface HumanApprovalDecision {
  readonly required: boolean;
  readonly reason: HumanApprovalReason;
  readonly rule_ids?: readonly string[];
  readonly revision?: number;
  readonly authority_id?: string;
}

export type BoundaryEffect = Readonly<Record<string, unknown>>;

export interface ConfirmedBoundary {
  readonly authority_id: string;
  readonly effects: readonly BoundaryEffect[];
}

function stableKey(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableKey).join(",")}]`;
  if (value !== null && typeof value === "object")
    return `{${Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, entry]) => `${JSON.stringify(key)}:${stableKey(entry)}`)
      .join(",")}}`;
  return JSON.stringify(value) ?? "null";
}

function boundaryKey(effect: BoundaryEffect): string {
  const { step_id: _step_id, tenant_id: _tenant_id, ...rest } = effect;
  return stableKey(rest);
}

export function effectsWithin(
  next: readonly BoundaryEffect[],
  confirmed: readonly BoundaryEffect[],
): boolean {
  const allowed = new Set(confirmed.map(boundaryKey));
  return next.every((effect) => allowed.has(boundaryKey(effect)));
}

export function boundaryEffectsOf(manifest: unknown): BoundaryEffect[] | null {
  const effects = (manifest as { effects?: unknown } | null)?.effects;
  return Array.isArray(effects)
    ? effects.filter(
        (effect): effect is BoundaryEffect =>
          !!effect && typeof effect === "object" && !Array.isArray(effect),
      )
    : null;
}

export function approvalRuleId(rule: ApprovalRuleTarget): string {
  const target = [rule.area, rule.connector_id ?? "*", rule.operation ?? "*"].join("|");
  return rule.class === "egress" ? `egress|${target}` : target;
}

function sameTarget(a: ApprovalRuleTarget, b: ApprovalRuleTarget): boolean {
  return (
    a.class === b.class &&
    a.area === b.area &&
    a.connector_id === b.connector_id &&
    a.operation === b.operation
  );
}

export function governingRule<R extends ApprovalRule>(
  rules: readonly R[],
  target: ApprovalRuleTarget,
): R | null {
  for (const scope of [
    target,
    { ...target, operation: null },
    { ...target, connector_id: null, operation: null },
    { class: target.class, area: "workspace", connector_id: null, operation: null },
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
  readonly boundary?: {
    readonly effects: readonly BoundaryEffect[];
    readonly confirmed: readonly ConfirmedBoundary[];
  };
}): HumanApprovalDecision {
  const match = matchApprovalRule(input.policy, input.effects);
  if (match.covered)
    return { required: false, reason: "rule", rule_ids: match.rule_ids, revision: match.revision };
  const boundary = input.boundary;
  const covering = boundary?.confirmed.find((confirmed) =>
    effectsWithin(boundary.effects, confirmed.effects),
  );
  if (covering)
    return { required: false, reason: "confirmed", authority_id: covering.authority_id };
  if (match.reason === "no_writes") return { required: false, reason: "read_only" };
  return { required: true, reason: "none" };
}
