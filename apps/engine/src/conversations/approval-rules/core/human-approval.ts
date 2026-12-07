export type HumanApprovalReason = "rule" | "confirmed" | "none";

export interface HumanApprovalDecision {
  readonly required: boolean;
  readonly reason: HumanApprovalReason;
  readonly rule_id?: string;
  readonly authority_id?: string;
}

export type DeclaredEffect = Readonly<Record<string, unknown>>;

export interface ConfirmedBoundary {
  readonly authority_id: string;
  readonly effects: readonly DeclaredEffect[];
}

export interface CoveringRule {
  readonly rule_id: string;
}

export const RULE_TOOL = "run_workflow";

function stableKey(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableKey).join(",")}]`;
  if (value !== null && typeof value === "object")
    return `{${Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, entry]) => `${JSON.stringify(key)}:${stableKey(entry)}`)
      .join(",")}}`;
  return JSON.stringify(value) ?? "null";
}

function effectKey(effect: DeclaredEffect): string {
  const { step_id: _step_id, tenant_id: _tenant_id, ...rest } = effect;
  return stableKey(rest);
}

export function effectsWithin(
  next: readonly DeclaredEffect[],
  confirmed: readonly DeclaredEffect[],
): boolean {
  const allowed = new Set(confirmed.map(effectKey));
  return next.every((effect) => allowed.has(effectKey(effect)));
}

export function decideHumanApproval(input: {
  readonly effects: readonly DeclaredEffect[];
  readonly rule: CoveringRule | null;
  readonly confirmed: readonly ConfirmedBoundary[];
}): HumanApprovalDecision {
  if (input.rule) return { required: false, reason: "rule", rule_id: input.rule.rule_id };
  const covering = input.confirmed.find((boundary) =>
    effectsWithin(input.effects, boundary.effects),
  );
  if (covering)
    return { required: false, reason: "confirmed", authority_id: covering.authority_id };
  return { required: true, reason: "none" };
}

export function declaredEffectsOf(manifest: unknown): DeclaredEffect[] | null {
  const effects = (manifest as { effects?: unknown } | null)?.effects;
  return Array.isArray(effects)
    ? effects.filter(
        (effect): effect is DeclaredEffect =>
          !!effect && typeof effect === "object" && !Array.isArray(effect),
      )
    : null;
}
