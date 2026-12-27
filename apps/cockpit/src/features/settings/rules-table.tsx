import type { ReactNode } from "react";
import { Button } from "@/components/cockpit/patterns";
import { useI18n } from "@/lib/i18n-context";
import { approvalRuleId } from "./external-approvals-model";
import {
  type RowState,
  type RowTarget,
  type RuleMode,
  rowState,
  type TableRow,
  type TableRule,
} from "./rules-table-model";

export const RULES_TABLE_ID = "approval-rules-table";
const CELL = "px-2 py-2 align-middle max-md:block max-md:px-0 max-md:py-0.5";
const HEAD = "px-2 py-2 text-left text-xs font-medium text-muted-foreground";
const OPTION =
  "cursor-pointer select-none whitespace-nowrap px-2.5 py-1 text-sm has-[:checked]:bg-primary has-[:checked]:text-primary-foreground has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60";

export type RuleChoice = RuleMode | "inherit";

export interface RuleCounts {
  readonly held: number;
  readonly allowed: number;
}

export interface RuleProposal {
  readonly approval_id: string;
  readonly proposed_via: string;
  readonly summary: string;
}

export function ruleControlId(target: RowTarget): string {
  return `approval-rule-${encodeURIComponent(approvalRuleId(target))}`;
}

function RuleControl({
  target,
  label,
  choice,
  disabled,
  onChoose,
}: {
  target: RowTarget;
  label: string;
  choice: RuleChoice;
  disabled: boolean;
  onChoose: (choice: RuleChoice) => void;
}) {
  const { t } = useI18n();
  const id = ruleControlId(target);
  const options: { value: RuleChoice; label: string }[] = [
    {
      value: "inherit",
      label: t(
        target.area === "workspace"
          ? "approvalSettings.table.default"
          : "approvalSettings.table.inherit",
      ),
    },
    { value: "ask", label: t("approvalSettings.table.ask") },
    { value: "allow", label: t("approvalSettings.table.allow") },
  ];
  return (
    <div
      id={id}
      role="radiogroup"
      aria-label={label}
      tabIndex={-1}
      className="inline-flex shrink-0 overflow-hidden rounded-md border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      data-testid="approval-rule-control"
    >
      {options.map((option) => (
        <label key={option.value} className={OPTION}>
          <input
            type="radio"
            className="sr-only"
            name={id}
            value={option.value}
            checked={choice === option.value}
            disabled={disabled}
            onChange={() => onChoose(option.value)}
          />
          {option.label}
        </label>
      ))}
    </div>
  );
}

function stateText(state: RowState, egress: boolean, t: ReturnType<typeof useI18n>["t"]) {
  const mode =
    state.mode === "allow"
      ? t("approvalSettings.table.modeAllow")
      : state.mode === "ask"
        ? t("approvalSettings.table.modeAsk")
        : t(egress ? "approvalSettings.table.modeAsk" : "approvalSettings.table.modeDefaultWrites");
  const where =
    state.kind === "set"
      ? t("approvalSettings.table.setHere")
      : state.kind === "inherited"
        ? t("approvalSettings.table.inheritedFrom", {
            level: t(`approvalSettings.table.level.${state.from}`),
          })
        : t("approvalSettings.table.byDefault");
  return `${where} · ${mode}`;
}

export interface RulesTableEntry {
  readonly row: TableRow;
  readonly label: string;
  readonly extra?: ReactNode;
}

export function RulesTable({
  entries,
  rules,
  decisions,
  proposals,
  highlighted,
  disabled,
  openingProposal,
  onChoose,
  onOpenProposal,
}: {
  entries: readonly RulesTableEntry[];
  rules: readonly TableRule[];
  decisions: Readonly<Record<string, RuleCounts>>;
  proposals: Readonly<Record<string, readonly RuleProposal[]>>;
  highlighted: string | null;
  disabled: boolean;
  openingProposal: string | null;
  onChoose: (target: RowTarget, choice: RuleChoice) => void;
  onOpenProposal: (approval_id: string) => void;
}) {
  const { t } = useI18n();
  return (
    <table
      id={RULES_TABLE_ID}
      className="w-full border-collapse text-sm max-md:block"
      data-testid="approval-rules-table"
    >
      <caption className="sr-only">{t("approvalSettings.table.caption")}</caption>
      <thead className="border-b max-md:sr-only">
        <tr>
          <th scope="col" className={HEAD}>
            {t("approvalSettings.table.rule")}
          </th>
          <th scope="col" className={HEAD}>
            {t("approvalSettings.table.state")}
          </th>
          <th scope="col" className={HEAD}>
            {t("approvalSettings.table.control")}
          </th>
          <th scope="col" className={HEAD}>
            {t("approvalSettings.table.counts")}
          </th>
        </tr>
      </thead>
      <tbody className="max-md:block">
        {entries.flatMap(({ row, label, extra }) =>
          [row.target, { ...row.target, class: "egress" as const }].map((target) => {
            const id = approvalRuleId(target);
            const egress = target.class === "egress";
            const name = egress ? `${t("workspace.approvals.egress")} · ${label}` : label;
            const state = rowState(rules, target);
            const counts = decisions[id] ?? { held: 0, allowed: 0 };
            const open = proposals[id] ?? [];
            const lit = highlighted === id;
            return (
              <tr
                key={id}
                className={`border-b max-md:grid max-md:gap-1 max-md:py-2 ${lit ? "bg-muted ring-2 ring-ring/60 ring-inset" : ""}`}
                data-testid="approval-rule-row"
                data-rule-id={id}
                data-rule-level={row.level}
                data-highlighted={lit ? "true" : undefined}
                data-match={row.match ? "true" : undefined}
              >
                <th
                  scope="row"
                  className={`${CELL} text-left font-normal [overflow-wrap:anywhere] ${row.level === "connector" ? "md:pl-5" : row.level === "action" ? "md:pl-8" : ""} ${row.level === "workspace" || row.level === "driver" ? "font-medium" : ""}`}
                >
                  {name}
                  {open.map((proposal) => (
                    <span
                      key={proposal.approval_id}
                      className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground"
                      title={proposal.summary}
                      data-testid="approval-rule-proposal"
                      data-approval-id={proposal.approval_id}
                    >
                      {t("approvalSettings.table.proposal", {
                        via: proposal.proposed_via.toUpperCase(),
                      })}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-label={t("approvalSettings.table.openProposalLabel", {
                          summary: proposal.summary,
                        })}
                        disabled={openingProposal !== null}
                        onClick={() => onOpenProposal(proposal.approval_id)}
                        data-testid="approval-rule-proposal-open"
                      >
                        {t("approvalSettings.table.openProposal")}
                      </Button>
                    </span>
                  ))}
                  {!egress && extra ? <div className="pt-1">{extra}</div> : null}
                </th>
                <td className={`${CELL} text-muted-foreground`} data-testid="approval-rule-state">
                  {stateText(state, egress, t)}
                </td>
                <td className={CELL}>
                  <RuleControl
                    target={target}
                    label={name}
                    choice={state.kind === "set" ? state.mode : "inherit"}
                    disabled={disabled}
                    onChoose={(choice) => onChoose(target, choice)}
                  />
                </td>
                <td
                  className={`${CELL} whitespace-nowrap text-muted-foreground tabular-nums`}
                  data-testid="approval-rule-counts"
                >
                  {t("approvalSettings.table.held", { count: counts.held })} ·{" "}
                  {t("approvalSettings.table.allowed", { count: counts.allowed })}
                </td>
              </tr>
            );
          }),
        )}
      </tbody>
    </table>
  );
}
