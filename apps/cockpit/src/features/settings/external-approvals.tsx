import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Skeleton } from "@ui/atoms/skeleton";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { apiCall } from "@/api/call";
import { ApiError } from "@/api/client";
import {
  Button,
  ConfirmDialog,
  Loadable,
  SectionSubheading,
  useConfirmTarget,
} from "@/components/cockpit/patterns";
import { reportFailure } from "@/lib/action-failure";
import { useI18n } from "@/lib/i18n-context";
import {
  approvalRuleId,
  type ExistingResource,
  type ExistingResources,
  existingOutsideRules,
  httpRuleTarget,
  ruleCoverageLines,
} from "./external-approvals-model";
import { openProposal, type ProposalOpenOutcome } from "./proposal-link";
import { RulesTable, ruleControlId, runRowName } from "./rules-table";
import { rulesTableRows, type TableRow } from "./rules-table-model";
import { type RunRule, runRuleMatches } from "./run-rules-model";
import { type Rule, useExternalApprovals } from "./use-external-approvals";

const PANEL = "mt-6 flex flex-col gap-3";
export const EXTERNAL_APPROVALS_ANCHOR = "external-approvals";
const HELP = "text-sm text-muted-foreground";
const SEARCH = "w-full rounded-md border bg-background px-3 py-2 text-sm";
const RULE_ROW = "flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b py-2";

export function ExternalApprovalsSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <section className={PANEL} data-slot="external-approvals-skeleton">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} aria-hidden className={RULE_ROW}>
          <Skeleton className={index % 2 ? "h-5 w-48" : "h-5 w-64"} />
          <Skeleton className="h-4 w-24" />
        </div>
      ))}
    </section>
  );
}

function AdoptAction({
  items,
  selected,
  disabled,
  onAdopt,
  testId,
}: {
  items: readonly ExistingResource[];
  selected: readonly string[];
  disabled: boolean;
  onAdopt: (ids: string[]) => void;
  testId: string;
}) {
  const { t } = useI18n();
  const chosen = items.every((item) => selected.includes(item.id));
  return chosen ? (
    <span className="text-xs text-muted-foreground" role="status" data-testid={`${testId}-chosen`}>
      {t("workspace.approvals.covers.adoptSelected")}
    </span>
  ) : (
    <Button
      variant="outline"
      size="sm"
      type="button"
      disabled={disabled}
      onClick={() => onAdopt(items.map((item) => item.id))}
      data-testid={testId}
    >
      {t("workspace.approvals.covers.adopt")}
    </Button>
  );
}

export function RuleCoverage({
  rules,
  connectorName,
  uses,
  existing,
  selected = [],
  disabled = false,
  onAdopt,
}: {
  rules: readonly Rule[];
  connectorName: (id: string) => string | undefined;
  uses: Readonly<Record<string, number>>;
  existing?: ExistingResources;
  selected?: readonly string[];
  disabled?: boolean;
  onAdopt?: (ids: string[]) => void;
}) {
  const { t } = useI18n();
  if (rules.length === 0) return null;
  const others = existingOutsideRules(existing);
  const names = (items: readonly ExistingResource[]) => items.map((item) => item.name).join(", ");
  return (
    <div className="flex flex-col gap-1" data-testid="external-approvals-coverage">
      <SectionSubheading>{t("workspace.approvals.covers.title")}</SectionSubheading>
      <p className={HELP}>{t("workspace.approvals.covers.help")}</p>
      <ul className="flex flex-col divide-y">
        {ruleCoverageLines(rules, connectorName, uses, t, existing).map((line) => (
          <li
            key={line.id}
            className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-1.5 text-sm"
            data-testid="external-approvals-coverage-rule"
            data-rule-mode={line.mode}
          >
            <span className="min-w-0 flex-1 basis-48 [overflow-wrap:anywhere]">{line.text}</span>
            <span className="text-xs text-muted-foreground tabular-nums">
              {line.uses === 0
                ? t("workspace.approvals.covers.unused")
                : line.uses === 1
                  ? t("workspace.approvals.covers.usedOnce")
                  : t("workspace.approvals.covers.usedTimes", { count: line.uses })}
            </span>
            {line.notYet.length > 0 ? (
              <div
                className="flex basis-full flex-wrap items-center gap-x-3 gap-y-1"
                data-testid="external-approvals-coverage-not-yet"
              >
                <span className="text-muted-foreground [overflow-wrap:anywhere]">
                  {t("workspace.approvals.covers.notYet", { names: names(line.notYet) })}
                </span>
                {onAdopt ? (
                  <AdoptAction
                    items={line.notYet}
                    selected={selected}
                    disabled={disabled}
                    onAdopt={onAdopt}
                    testId="external-approvals-coverage-adopt"
                  />
                ) : null}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {others.length > 0 ? (
        <div
          className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm"
          data-testid="external-approvals-coverage-others"
        >
          <span className="text-muted-foreground [overflow-wrap:anywhere]">
            {t("workspace.approvals.covers.notYetOthers", { names: names(others) })}
          </span>
          {onAdopt ? (
            <AdoptAction
              items={others}
              selected={selected}
              disabled={disabled}
              onAdopt={onAdopt}
              testId="external-approvals-coverage-adopt-others"
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function ExternalApprovals({ tenant }: { tenant: string }) {
  const { t } = useI18n();
  const {
    view,
    query,
    draft,
    setDraft,
    toolsByConnector,
    inspect,
    selectLegacy,
    setSelectLegacy,
    save,
  } = useExternalApprovals(tenant);
  const [manual, setManual] = useState<Record<string, string>>({});
  const [extra, setExtra] = useState<Record<string, string[]>>({});
  const [search, setSearch] = useState("");
  const [invalid, setInvalid] = useState<string | null>(null);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const [unknownRule, setUnknownRule] = useState(false);
  const [openingProposal, setOpeningProposal] = useState<string | null>(null);
  const [proposalOutcome, setProposalOutcome] = useState<ProposalOpenOutcome | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const client = useQueryClient();
  const revokeConfirm = useConfirmTarget<RunRule>();
  const revokeRun = useMutation({
    mutationFn: (run: RunRule) =>
      apiCall("post", "/v1/workflows/{id}/execution-authorities/{authority_id}/revoke", {
        path: { id: run.workflow_id, authority_id: run.rule_id },
      }),
    onSuccess: (_result, run) => {
      toast.success(t("approvalSettings.runs.revoked", { name: run.workflow_name }));
      revokeConfirm.close();
    },
    onError: (error) => {
      revokeConfirm.close();
      reportFailure(t("approvalSettings.runs.revokeFailed"), error);
    },
    onSettled: (_result, _error, run) =>
      Promise.all([
        client.invalidateQueries({ queryKey: ["external-approvals", tenant] }),
        client.invalidateQueries({ queryKey: ["settings-approvals"] }),
        client.invalidateQueries({ queryKey: ["attention"] }),
        client.invalidateQueries({ queryKey: ["workflow-authorities", run.workflow_id] }),
      ]),
  });
  const linked = useRef(false);
  const loaded = view !== undefined;
  useEffect(() => {
    if (!loaded || linked.current) return;
    linked.current = true;
    const ruleId = new URLSearchParams(window.location.search).get("rule_id");
    if (!ruleId) return;
    const control = document.getElementById(`approval-rule-${encodeURIComponent(ruleId)}`);
    if (!control) {
      setUnknownRule(true);
      return;
    }
    control.closest("tr")?.scrollIntoView?.({ block: "center" });
    control.focus({ preventScroll: true });
    setHighlighted(ruleId);
  }, [loaded]);
  useEffect(() => {
    if (!highlighted) return;
    const clear = () => setHighlighted(null);
    const options = { once: true, capture: true } as const;
    document.addEventListener("pointerdown", clear, options);
    document.addEventListener("keydown", clear, options);
    return () => {
      document.removeEventListener("pointerdown", clear, options);
      document.removeEventListener("keydown", clear, options);
    };
  }, [highlighted]);
  if (!view)
    return query.isError ? (
      <p role="status">{t("workspace.approvals.loadFailed")}</p>
    ) : (
      <Loadable loading skeleton={<ExternalApprovalsSkeleton />}>
        {null}
      </Loadable>
    );
  const current = draft ?? { revision: view.revision, rules: view.rules, adopt: [] };
  const rows = rulesTableRows(
    view,
    Object.fromEntries(
      view.catalog.map((c) => [c.id, [...(extra[c.id] ?? []), ...(toolsByConnector[c.id] ?? [])]]),
    ),
    search,
  );
  const runs = (view.runs ?? []).filter((run) => runRuleMatches(run, search));
  const connectorOf = (row: TableRow) =>
    row.level === "connector"
      ? view.catalog.find((c) => c.id === row.target.connector_id)
      : undefined;
  const rowLabel = (row: TableRow): string => {
    if (row.level === "workspace") return t("workspace.approvals.workspace");
    if (row.level === "driver") return areaName(row.target.area);
    if (row.level === "connector" && row.connector)
      return `${row.connector.name} · ${t(`apps.environment.${row.connector.environment as "dev" | "prod"}`)}`;
    return row.target.operation ?? "";
  };
  const areaName = (area: string): string =>
    (
      ({
        postgres: "SQL",
        local_browser: t("workspace.approvals.browser"),
        local_files: t("workspace.approvals.files"),
        local_computer: t("workspace.approvals.computer"),
      }) as Record<string, string>
    )[area] ?? area.toUpperCase();
  const connectorTools = (c: (typeof view.catalog)[number]): ReactNode => {
    const legacyConnector = view.legacy.some((r) => r.id === c.id);
    if (!legacyConnector && c.area !== "http" && c.area !== "mcp") return null;
    return (
      <div className="flex flex-col gap-1">
        {legacyConnector && (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              disabled={save.isPending}
              checked={current.adopt.includes(c.id)}
              onChange={(e) =>
                setDraft({
                  ...current,
                  adopt: e.target.checked
                    ? [...current.adopt, c.id]
                    : current.adopt.filter((id) => id !== c.id),
                })
              }
            />
            {t("workspace.approvals.adoptConnector")}
          </label>
        )}
        {c.area === "http" && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              className="min-w-40 flex-1 rounded-md border bg-background px-2 py-1 text-sm"
              aria-label={`${t("workspace.approvals.httpTarget")} · ${c.name}`}
              aria-invalid={invalid === c.id ? true : undefined}
              aria-describedby={
                invalid === c.id ? `external-approvals-target-error-${c.id}` : undefined
              }
              placeholder="POST /…"
              title={`POST ${c.origin ?? "https://example.com"}/…`}
              value={manual[c.id] ?? ""}
              onChange={(e) => {
                setManual({ ...manual, [c.id]: e.target.value });
                if (invalid === c.id) setInvalid(null);
              }}
            />
            <Button
              data-testid="external-approvals-add-action"
              variant="outline"
              size="sm"
              type="button"
              disabled={!manual[c.id]?.trim()}
              onClick={() => {
                const value = httpRuleTarget(manual[c.id] ?? "", c.origin);
                if (!value) {
                  setInvalid(c.id);
                  return;
                }
                setExtra({ ...extra, [c.id]: [...(extra[c.id] ?? []), value] });
                setManual({ ...manual, [c.id]: "" });
              }}
            >
              {t("workspace.approvals.add")}
            </Button>
            {invalid === c.id ? (
              <p
                id={`external-approvals-target-error-${c.id}`}
                role="alert"
                className="basis-full text-sm text-destructive"
                data-testid="external-approvals-target-error"
              >
                {t("workspace.approvals.httpTargetInvalid", {
                  origin: c.origin ?? "https://example.com",
                })}
              </p>
            ) : null}
          </div>
        )}
        {c.area === "mcp" && (
          <div>
            <Button
              data-testid="external-approvals-load-tools"
              variant="outline"
              size="sm"
              type="button"
              disabled={inspect.isPending}
              onClick={() => inspect.mutate(c.id)}
            >
              {t("workspace.approvals.loadTools")}
            </Button>
          </div>
        )}
        {inspect.isError && inspect.variables === c.id && (
          <p role="alert">{t("workspace.approvals.toolsFailed")}</p>
        )}
      </div>
    );
  };
  const legacyPicker =
    view.legacy.length > 0 ? (
      <>
        <label>
          <input
            type="checkbox"
            checked={selectLegacy}
            disabled={save.isPending}
            onChange={(e) => {
              setSelectLegacy(e.target.checked);
              if (!e.target.checked && draft) setDraft({ ...draft, adopt: [] });
            }}
          />{" "}
          {t("workspace.approvals.adopt")}
        </label>
        {selectLegacy && (
          <fieldset disabled={save.isPending}>
            <Button
              data-testid="external-approvals-select-existing"
              variant="outline"
              size="sm"
              type="button"
              onClick={() =>
                setDraft({
                  ...current,
                  adopt:
                    current.adopt.length === view.legacy.length ? [] : view.legacy.map((r) => r.id),
                })
              }
            >
              {current.adopt.length === view.legacy.length
                ? t("workspace.approvals.clear")
                : t("workspace.approvals.all")}
            </Button>
            {view.legacy.map((r) => (
              <label key={r.id} className="block">
                <input
                  type="checkbox"
                  checked={current.adopt.includes(r.id)}
                  onChange={(e) =>
                    setDraft({
                      ...current,
                      adopt: e.target.checked
                        ? [...current.adopt, r.id]
                        : current.adopt.filter((id) => id !== r.id),
                    })
                  }
                />{" "}
                {r.name} ·{" "}
                {r.kind === "task"
                  ? t("workspace.approvals.task")
                  : r.kind === "workflow"
                    ? t("scope.workflow")
                    : t("scope.connector")}
              </label>
            ))}
          </fieldset>
        )}
      </>
    ) : null;
  const displayedRules = view.rules.some((r) => r.class === "egress" && r.area === "workspace")
    ? view.rules
    : [
        ...view.rules,
        {
          class: "egress" as const,
          area: "workspace" as const,
          connector_id: null,
          operation: null,
          mode: "ask" as const,
        },
      ];
  return (
    <section
      id={EXTERNAL_APPROVALS_ANCHOR}
      className={`${PANEL} scroll-mt-6`}
      data-testid="external-approvals"
    >
      <RuleCoverage
        rules={displayedRules}
        connectorName={(id) => view.catalog.find((c) => c.id === id)?.name}
        uses={view.uses ?? {}}
        existing={{
          legacy: view.legacy,
          areaOf: (id) => view.catalog.find((c) => c.id === id)?.area,
        }}
        selected={current.adopt}
        disabled={save.isPending}
        onAdopt={(ids) => {
          setSelectLegacy(true);
          setDraft({ ...current, adopt: [...new Set([...current.adopt, ...ids])] });
        }}
      />
      <div className="flex flex-col gap-3" data-testid="external-approvals-editor">
        <SectionSubheading>{t("approvalSettings.rules.edit")}</SectionSubheading>
        <p className={HELP}>{t("workspace.approvals.help")}</p>
        <p className={HELP}>{t("workspace.approvals.egressHelp")}</p>
        <input
          ref={searchRef}
          className={SEARCH}
          type="search"
          aria-label={t("workspace.approvals.search")}
          aria-describedby="approval-rules-search-hint"
          placeholder={t("workspace.approvals.searchPlaceholder")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            const first = rows.find((row) => row.match);
            if (!first) return;
            setHighlighted(approvalRuleId(first.target));
            document.getElementById(ruleControlId(first.target))?.focus();
          }}
          data-testid="approval-rules-search"
        />
        <p id="approval-rules-search-hint" className="text-xs text-muted-foreground">
          {t("approvalSettings.table.searchHint")}
        </p>
        {unknownRule ? (
          <p role="status" className={HELP} data-testid="approval-rules-unknown-rule">
            {t("approvalSettings.table.unknownRule")}
          </p>
        ) : null}
        {proposalOutcome && proposalOutcome.kind !== "opened" ? (
          <p role="alert" className={HELP} data-testid="approval-rules-proposal-error">
            {t(
              proposalOutcome.kind === "closed"
                ? "approvalSettings.table.proposalClosed"
                : "approvalSettings.table.proposalFailed",
            )}
          </p>
        ) : null}
        {view.catalog.length === 0 ? (
          <p className={HELP} data-testid="approval-rules-no-connectors">
            {t("approvalSettings.table.noConnectors")}
          </p>
        ) : null}
        {rows.length === 0 && runs.length === 0 ? (
          <p role="status" className={HELP} data-testid="approval-rules-no-match">
            {t("approvalSettings.table.noMatch", { term: search.trim() })}
          </p>
        ) : (
          <RulesTable
            entries={rows.map((row) => ({
              row,
              label: rowLabel(row),
              extra: connectorOf(row) ? connectorTools(connectorOf(row)!) : null,
            }))}
            rules={current.rules}
            decisions={view.decisions ?? {}}
            proposals={view.proposals ?? {}}
            highlighted={highlighted}
            runs={runs}
            onRevokeRun={revokeConfirm.ask}
            disabled={save.isPending || revokeRun.isPending}
            openingProposal={openingProposal}
            onOpenProposal={(id) => {
              setOpeningProposal(id);
              setProposalOutcome(null);
              void openProposal(id).then((outcome) => {
                setOpeningProposal(null);
                setProposalOutcome(outcome);
              });
            }}
            onChoose={(target, choice) => {
              const rules = current.rules.filter(
                (r) => approvalRuleId(r) !== approvalRuleId(target),
              );
              if (choice !== "inherit") rules.push({ ...target, mode: choice } as Rule);
              setDraft({ ...current, rules });
            }}
          />
        )}
        {legacyPicker}
      </div>
      <ConfirmDialog
        {...revokeConfirm.dialog()}
        object={revokeConfirm.target ? runRowName(revokeConfirm.target, t) : ""}
        verb={t("workflowApprovals.revoke")}
        consequence={t("approvalSettings.confirmed.revokeConsequence")}
        confirmLabel={t("workflowApprovals.revoke")}
        destructive
        pending={revokeRun.isPending}
        onConfirm={() => {
          if (revokeConfirm.target) revokeRun.mutate(revokeConfirm.target);
        }}
        testId="approval-run-revoke-confirm"
      />
      {draft ? (
        <Button
          data-testid="external-approvals-save"
          size="sm"
          type="button"
          disabled={!draft || save.isPending}
          onClick={() => draft && save.mutate(draft)}
        >
          {t("workspace.approvals.save")}
          {current.adopt.length ? ` (${current.adopt.length})` : ""}
        </Button>
      ) : null}
      {save.isSuccess && !draft && <p role="status">{t("workspace.approvals.saved")}</p>}
      {save.isError && (
        <p role="alert" data-testid="external-approvals-save-error">
          {t(
            save.error instanceof ApiError && save.error.status === 422
              ? "workspace.approvals.saveInvalid"
              : "workspace.approvals.saveFailed",
          )}{" "}
          <Button
            data-testid="external-approvals-reload"
            variant="outline"
            size="sm"
            type="button"
            onClick={() => {
              setDraft(null);
              save.reset();
              void query.refetch();
            }}
          >
            {t("workspace.approvals.reload")}
          </Button>
        </p>
      )}
    </section>
  );
}
