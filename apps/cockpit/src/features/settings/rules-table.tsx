import { type ReactNode, useId, useState } from "react";
import { absolute, workflowHref } from "@/app/links";
import { Button } from "@/components/cockpit/patterns";
import type { TranslationKey } from "@/lib/i18n";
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
import { type AskAgainReason, type RunRule, visibleTargets } from "./run-rules-model";

export const RULES_TABLE_ID = "approval-rules-table";
const CELL =
  "px-2 py-2 align-middle @max-[52rem]/rules:block @max-[52rem]/rules:px-0 @max-[52rem]/rules:py-0.5";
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

type Translate = ReturnType<typeof useI18n>["t"];

export function runReasonText(reason: AskAgainReason, t: Translate): string {
  const key = `approvalSettings.runs.reason.${reason.kind}` as TranslationKey;
  if (reason.kind === "new_write" || reason.kind === "new_read")
    return t(key, { target: reason.target });
  if (reason.kind === "new_version") return t(key, { version: String(reason.version ?? "–") });
  return t(key);
}

export function runRowName(run: RunRule, t: Translate): string {
  return t("approvalSettings.runs.name", {
    name: run.workflow_name,
    version: String(run.version ?? "–"),
  });
}

export function EffectList({
  label,
  items,
  name,
  collapsible,
}: {
  label: string;
  items: readonly string[];
  name: string;
  collapsible: boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const listId = useId();
  const toggles = collapsible && visibleTargets(items, false).more > 0;
  const { shown, more } = visibleTargets(items, open || !collapsible);
  return (
    <span id={listId} className="block [overflow-wrap:anywhere]" data-testid="approval-run-effect">
      {label}: {shown.length === 0 ? t("approvalSettings.runs.nothing") : shown.join(", ")}
      {toggles ? (
        <>
          {" "}
          <button
            type="button"
            className="underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-ring"
            aria-expanded={open}
            aria-controls={listId}
            aria-label={
              open
                ? t("approvalSettings.runs.fewerLabel", { name })
                : t("approvalSettings.runs.moreLabel", { count: String(items.length), name })
            }
            onClick={() => setOpen((value) => !value)}
            data-testid="approval-run-more"
          >
            {open
              ? t("approvalSettings.runs.fewer")
              : t("approvalSettings.runs.more", { count: String(more) })}
          </button>
        </>
      ) : null}
    </span>
  );
}

function RunRows({
  runs,
  highlighted,
  disabled,
  onRevoke,
}: {
  runs: readonly RunRule[];
  highlighted: string | null;
  disabled: boolean;
  onRevoke: (run: RunRule) => void;
}) {
  const { t, dateTime } = useI18n();
  const when = (date: string) => (dateTime ? dateTime(date) : date);
  return (
    <tbody className="@max-[52rem]/rules:block" data-testid="approval-run-rows">
      <tr className="border-b @max-[52rem]/rules:block">
        <th
          scope="rowgroup"
          colSpan={4}
          className="px-2 pt-4 pb-1 text-left font-medium @max-[52rem]/rules:block @max-[52rem]/rules:px-0"
        >
          {t("approvalSettings.runs.group")}
          <span className="block text-xs font-normal text-muted-foreground">
            {t("approvalSettings.runs.groupHint")}
          </span>
        </th>
      </tr>
      {runs.map((run) => {
        const name = runRowName(run, t);
        const lit = highlighted === run.rule_id;
        const facts = [
          t("approvalSettings.runs.confirmedBy", {
            person: run.confirmed_by ?? t("approvalSettings.runs.formerMember"),
          }),
          run.since ? t("approvalSettings.runs.since", { date: when(run.since) }) : null,
          run.until
            ? t("approvalSettings.runs.until", { date: when(run.until) })
            : t("approvalSettings.runs.untilRevoked"),
          run.max_runs !== null && run.remaining_runs !== null
            ? t("approvalSettings.runs.remaining", {
                count: String(run.remaining_runs),
                max: String(run.max_runs),
              })
            : null,
        ].filter((fact): fact is string => fact !== null);
        return (
          <tr
            key={run.rule_id}
            className={`border-b @max-[52rem]/rules:grid @max-[52rem]/rules:gap-1 @max-[52rem]/rules:py-2 ${lit ? "bg-muted ring-2 ring-ring/60 ring-inset" : ""}`}
            data-testid="approval-run-row"
            data-rule-id={run.rule_id}
            data-run-state={run.state}
            data-highlighted={lit ? "true" : undefined}
          >
            <th scope="row" className={`${CELL} text-left font-normal [overflow-wrap:anywhere]`}>
              <a
                className="font-medium underline underline-offset-2"
                href={absolute(workflowHref(run.workflow_id))}
                data-testid="approval-run-name"
              >
                {name}
              </a>
              <span
                className="block text-xs text-muted-foreground"
                data-testid="approval-run-facts"
              >
                {facts.join(" · ")}
              </span>
            </th>
            <td
              className={`${CELL} text-muted-foreground [overflow-wrap:anywhere]`}
              data-testid="approval-run-state"
            >
              {run.state === "confirmed"
                ? t("approvalSettings.runs.confirmed")
                : t("approvalSettings.runs.asksAgain", {
                    explanation: run.reasons.map((reason) => runReasonText(reason, t)).join("; "),
                  })}
            </td>
            <td className={CELL}>
              <fieldset
                id={`approval-rule-${encodeURIComponent(run.rule_id)}`}
                aria-label={name}
                tabIndex={-1}
                className="m-0 inline-flex min-w-0 border-0 p-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                data-testid="approval-run-control"
              >
                {run.state === "confirmed" ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={disabled}
                    aria-label={t("approvalSettings.runs.revokeItem", { name })}
                    onClick={() => onRevoke(run)}
                    data-testid="approval-run-revoke"
                  >
                    {t("workflowApprovals.revoke")}
                  </Button>
                ) : (
                  <a
                    className="text-sm underline underline-offset-2"
                    href={absolute(workflowHref(run.workflow_id))}
                    data-testid="approval-run-open"
                  >
                    {t("approvalSettings.runs.open")}
                  </a>
                )}
              </fieldset>
            </td>
            <td
              className={`${CELL} text-xs text-muted-foreground [overflow-wrap:anywhere]`}
              aria-label={t("approvalSettings.runs.counts")}
              data-testid="approval-run-effects"
            >
              <EffectList
                label={t("approvalSettings.runs.reads")}
                items={run.reads}
                name={name}
                collapsible={false}
              />
              <EffectList
                label={t("approvalSettings.runs.writes")}
                items={run.writes}
                name={name}
                collapsible={false}
              />
              <EffectList
                label={t("approvalSettings.runs.targets")}
                items={run.targets}
                name={name}
                collapsible
              />
            </td>
          </tr>
        );
      })}
    </tbody>
  );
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
  runs = [],
  onRevokeRun = () => {},
}: {
  runs?: readonly RunRule[];
  onRevokeRun?: (run: RunRule) => void;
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
    <div className="@container/rules w-full overflow-x-auto" data-testid="approval-rules-frame">
      <table
        id={RULES_TABLE_ID}
        className="w-full border-collapse text-sm @max-[52rem]/rules:block"
        data-testid="approval-rules-table"
      >
        <caption className="sr-only">{t("approvalSettings.table.caption")}</caption>
        <thead className="border-b @max-[52rem]/rules:sr-only">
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
        <tbody className="@max-[52rem]/rules:block">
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
                  className={`border-b @max-[52rem]/rules:grid @max-[52rem]/rules:gap-1 @max-[52rem]/rules:py-2 ${lit ? "bg-muted ring-2 ring-ring/60 ring-inset" : ""}`}
                  data-testid="approval-rule-row"
                  data-rule-id={id}
                  data-rule-level={row.level}
                  data-highlighted={lit ? "true" : undefined}
                  data-match={row.match ? "true" : undefined}
                >
                  <th
                    scope="row"
                    className={`${CELL} text-left font-normal [overflow-wrap:anywhere] ${row.level === "connector" ? "@min-[52rem]/rules:pl-5" : row.level === "action" ? "@min-[52rem]/rules:pl-8" : ""} ${row.level === "workspace" || row.level === "driver" ? "font-medium" : ""}`}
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
        {runs.length > 0 ? (
          <RunRows
            runs={runs}
            highlighted={highlighted}
            disabled={disabled}
            onRevoke={onRevokeRun}
          />
        ) : null}
      </table>
    </div>
  );
}
