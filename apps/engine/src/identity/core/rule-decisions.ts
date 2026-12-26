export interface RuleDecisionCount {
  readonly held: number;
  readonly allowed: number;
}

export type RuleDecisionCounts = Readonly<Record<string, RuleDecisionCount>>;

export const RULE_DECISION_WINDOW_DAYS = 7;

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
