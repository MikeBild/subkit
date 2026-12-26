export interface RuleDecisionCount {
  readonly held: number;
  readonly allowed: number;
}

export type RuleDecisionCounts = Readonly<Record<string, RuleDecisionCount>>;

export const RULE_DECISION_WINDOW_DAYS = 7;

const WORKSPACE_RULE_CLASSES = new Set(["egress", "read", "write"]);

export function heldRuleId(
  reason: { readonly class: string; readonly rule_id: string } | undefined,
): string | null {
  if (!reason || !WORKSPACE_RULE_CLASSES.has(reason.class) || !reason.rule_id) return null;
  return reason.rule_id;
}

export function ruleDecisionCounts(
  rows: readonly { rule_id: string; outcome: string; count: number }[],
): RuleDecisionCounts {
  const counts: Record<string, RuleDecisionCount> = {};
  for (const row of rows) {
    if (row.outcome !== "held" && row.outcome !== "allowed") continue;
    const entry = counts[row.rule_id] ?? { held: 0, allowed: 0 };
    counts[row.rule_id] = { ...entry, [row.outcome]: entry[row.outcome] + row.count };
  }
  return counts;
}
