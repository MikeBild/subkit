import { type ApprovalRule, approvalRuleId } from "./approval-rule-match.ts";

export type ProposalSurface = "mcp" | "cli" | "http";
export type ApprovalModeOrDefault = ApprovalRule["mode"] | "default";

export interface RuleRowChange {
  readonly rule_id: string;
  readonly class: "operational" | "egress";
  readonly area: string;
  readonly connector_id: string | null;
  readonly operation: string | null;
  readonly from: ApprovalModeOrDefault;
  readonly to: ApprovalModeOrDefault;
}

export interface ClassChange {
  readonly class: string;
  readonly from: ApprovalRule["mode"];
  readonly to: ApprovalRule["mode"];
}

export type ApprovalChange =
  | {
      readonly kind: "rules";
      readonly base_revision: number;
      readonly rules: readonly ApprovalRule[];
      readonly adopt: readonly string[];
      readonly changes: readonly RuleRowChange[];
    }
  | {
      readonly kind: "classes";
      readonly base: Readonly<Record<string, ApprovalRule["mode"]>>;
      readonly next: Readonly<Record<string, ApprovalRule["mode"]>>;
      readonly changes: readonly ClassChange[];
    };

export function ruleRowChanges(
  before: readonly ApprovalRule[],
  after: readonly ApprovalRule[],
): RuleRowChange[] {
  const ids = [...new Set([...before, ...after].map(approvalRuleId))];
  const find = (rules: readonly ApprovalRule[], id: string) =>
    rules.find((rule) => approvalRuleId(rule) === id);
  return ids.flatMap((id) => {
    const old = find(before, id);
    const next = find(after, id);
    const row = (next ?? old) as ApprovalRule;
    const from = old?.mode ?? "default";
    const to = next?.mode ?? "default";
    return from === to
      ? []
      : [
          {
            rule_id: id,
            class: row.class === "egress" ? ("egress" as const) : ("operational" as const),
            area: row.area,
            connector_id: row.connector_id,
            operation: row.operation,
            from,
            to,
          },
        ];
  });
}

export function classChanges(
  base: Readonly<Record<string, ApprovalRule["mode"]>>,
  next: Readonly<Record<string, ApprovalRule["mode"]>>,
): ClassChange[] {
  return Object.keys(next).flatMap((id) => {
    const from = base[id];
    const to = next[id];
    return from && to && from !== to ? [{ class: id, from, to }] : [];
  });
}

const MODE_WORDS: Record<ApprovalModeOrDefault, string> = {
  ask: "ask",
  allow: "allow without asking",
  default: "default",
};

export function ruleTargetLabel(
  change: Pick<RuleRowChange, "area" | "connector_id" | "operation" | "class">,
  names: ReadonlyMap<string, string>,
): string {
  const kind = change.class === "egress" ? "Data for AI clients: rule" : "Rule";
  if (change.area === "workspace") return `${kind} for the whole workspace`;
  const connector = change.connector_id
    ? (names.get(change.connector_id) ?? change.connector_id)
    : `every ${change.area} connector`;
  return `${kind} for ${connector}${change.operation ? ` · ${change.operation}` : ""}`;
}

export function summarizeApprovalChange(
  change: ApprovalChange,
  names: ReadonlyMap<string, string> = new Map(),
): string {
  const lines =
    change.kind === "rules"
      ? change.changes.map(
          (c) => `${ruleTargetLabel(c, names)}: ${MODE_WORDS[c.from]} → ${MODE_WORDS[c.to]}`,
        )
      : change.changes.map((c) => `${c.class}: ${MODE_WORDS[c.from]} → ${MODE_WORDS[c.to]}`);
  if (change.kind === "rules" && change.adopt.length > 0)
    lines.push(`Apply the rules to ${change.adopt.length} existing resource(s)`);
  return lines.length > 0 ? lines.join("; ") : "No change to the current rules";
}

export interface OpenRuleProposal {
  readonly approval_id: string;
  readonly expires_at: string;
  readonly proposed_via: string;
  readonly summary: string;
}

export function openProposalsByRule(
  items: readonly (OpenRuleProposal & { readonly change: ApprovalChange })[],
): Record<string, OpenRuleProposal[]> {
  const byRule: Record<string, OpenRuleProposal[]> = {};
  for (const { change, ...proposal } of items) {
    if (change.kind !== "rules") continue;
    for (const row of change.changes)
      byRule[row.rule_id] = [...(byRule[row.rule_id] ?? []), proposal];
  }
  return byRule;
}
