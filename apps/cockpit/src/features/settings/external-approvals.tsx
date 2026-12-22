import { Skeleton } from "@ui/atoms/skeleton";
import { useEffect, useState } from "react";
import { ApiError } from "@/api/client";
import { Button, Loadable, SectionSubheading } from "@/components/cockpit/patterns";
import { useI18n } from "@/lib/i18n-context";
import {
  approvalRuleId,
  type ExistingResource,
  type ExistingResources,
  existingOutsideRules,
  httpRuleTarget,
  ruleCoverageLines,
} from "./external-approvals-model";
import { type Rule, useExternalApprovals } from "./use-external-approvals";

type Target = Omit<Rule, "mode">;

const PANEL = "mt-6 flex flex-col gap-3";
export const EXTERNAL_APPROVALS_ANCHOR = "external-approvals";
const HELP = "text-sm text-muted-foreground";
const SEARCH = "w-full rounded-md border bg-background px-3 py-2 text-sm";
const RULE_ROW = "flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b py-2";
const RULE_SELECT = "min-w-0 rounded-md border bg-background px-2 py-1 text-sm";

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
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!view) return;
    const ruleId = new URLSearchParams(window.location.search).get("rule_id");
    if (!ruleId) return;
    const control = document.getElementById(`approval-rule-${encodeURIComponent(ruleId)}`);
    if (!control) return;
    for (let parent = control.parentElement; parent; parent = parent.parentElement) {
      if (parent instanceof HTMLDetailsElement) parent.open = true;
    }
    setEditing(true);
    control.focus();
  }, [view]);
  if (!view)
    return query.isError ? (
      <p role="status">{t("workspace.approvals.loadFailed")}</p>
    ) : (
      <Loadable loading skeleton={<ExternalApprovalsSkeleton />}>
        {null}
      </Loadable>
    );
  const current = draft ?? { revision: view.revision, rules: view.rules, adopt: [] };
  const singleRow = (label: string, target: Target) => {
    const matches = (r: Rule) =>
      r.class === target.class &&
      r.area === target.area &&
      r.connector_id === target.connector_id &&
      r.operation === target.operation;
    const selected = current.rules.find(matches);
    const parents = [
      ...(target.operation ? [{ ...target, operation: null }] : []),
      ...(target.connector_id ? [{ ...target, connector_id: null, operation: null }] : []),
      { class: target.class, area: "workspace", connector_id: null, operation: null },
    ];
    const inherited = parents
      .map((parent) =>
        current.rules.find(
          (r) =>
            r.class === target.class &&
            r.area === parent.area &&
            r.connector_id === parent.connector_id &&
            r.operation === parent.operation,
        ),
      )
      .find(Boolean);
    const standard =
      inherited?.mode === "allow" && target.area !== "workspace"
        ? t("workspace.approvals.inheritAllow")
        : target.class === "egress"
          ? t("workspace.approvals.egressDefaultAsk")
          : t("workspace.approvals.inheritAsk");
    return (
      <label key={label} className={RULE_ROW}>
        <span className="min-w-0 flex-1 basis-32 break-words">{label}</span>
        <select
          id={`approval-rule-${encodeURIComponent(approvalRuleId(target))}`}
          className={RULE_SELECT}
          aria-label={label}
          disabled={save.isPending}
          value={selected?.mode ?? "default"}
          onChange={(e) => {
            const rules = current.rules.filter((r) => !matches(r));
            const mode = e.target.value;
            if (mode === "allow" || mode === "ask") rules.push({ ...target, mode });
            setDraft({ ...current, rules });
          }}
        >
          <option value="default">{standard}</option>
          <option value="ask">{t("workspace.approvals.ask")}</option>
          <option value="allow">{t("workspace.approvals.allow")}</option>
        </select>
      </label>
    );
  };
  const row = (label: string, target: Target) => (
    <div key={approvalRuleId(target)}>
      {singleRow(label, target)}
      {singleRow(`${t("workspace.approvals.egress")} · ${label}`, { ...target, class: "egress" })}
    </div>
  );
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
      <details
        className="group"
        open={editing || undefined}
        onToggle={(e) => setEditing(e.currentTarget.open)}
        data-testid="external-approvals-editor"
      >
        <summary
          className="cursor-pointer py-2 text-sm font-medium"
          data-testid="external-approvals-edit"
        >
          {t("approvalSettings.rules.edit")}
        </summary>
        <div className="flex flex-col gap-3 pt-2">
          <p className={HELP}>{t("workspace.approvals.help")}</p>
          <p className={HELP}>{t("workspace.approvals.egressHelp")}</p>
          <input
            className={SEARCH}
            type="search"
            aria-label={t("workspace.approvals.search")}
            placeholder={t("workspace.approvals.searchPlaceholder")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {row(t("workspace.approvals.workspace"), {
            area: "workspace",
            connector_id: null,
            operation: null,
          })}
          {view.areas.map((area) => (
            <div key={area}>
              {row(
                (
                  {
                    postgres: "SQL",
                    local_browser: t("workspace.approvals.browser"),
                    local_files: t("workspace.approvals.files"),
                    local_computer: t("workspace.approvals.computer"),
                  } as Record<string, string>
                )[area] ?? area.toUpperCase(),
                { area, connector_id: null, operation: null },
              )}
              {view.catalog
                .filter((c) => c.area === area)
                .map((c) => {
                  const term = search.trim().toLowerCase();
                  const all = c.name.toLowerCase().includes(term);
                  const ops = [
                    ...new Set([
                      ...c.operations,
                      ...(extra[c.id] ?? []),
                      ...(toolsByConnector[c.id] ?? []),
                    ]),
                  ]
                    .sort()
                    .filter((op) => all || op.toLowerCase().includes(term));
                  if (!all && !ops.length) return null;
                  return (
                    <details key={c.id} open={term ? true : undefined} className="pl-3">
                      <summary className="cursor-pointer py-2 text-sm font-medium">
                        {c.name} · {t(`apps.environment.${c.environment}`)}
                      </summary>
                      {view.legacy.some((r) => r.id === c.id) && (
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
                      {row(t("workspace.approvals.connector"), {
                        area,
                        connector_id: c.id,
                        operation: null,
                      })}
                      {area === "http" && (
                        <div className="flex flex-wrap items-center gap-2 py-2">
                          <input
                            className="min-w-48 flex-1 rounded-md border bg-background px-2 py-1 text-sm"
                            aria-label={t("workspace.approvals.httpTarget")}
                            aria-invalid={invalid === c.id ? true : undefined}
                            aria-describedby={
                              invalid === c.id
                                ? `external-approvals-target-error-${c.id}`
                                : undefined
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
                      {area === "mcp" && (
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
                      )}
                      {inspect.isError && inspect.variables === c.id && (
                        <p role="alert">{t("workspace.approvals.toolsFailed")}</p>
                      )}
                      {ops.map((op) => row(op, { area, connector_id: c.id, operation: op }))}
                    </details>
                  );
                })}
            </div>
          ))}
          {view.legacy.length > 0 && (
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
                          current.adopt.length === view.legacy.length
                            ? []
                            : view.legacy.map((r) => r.id),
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
          )}
        </div>
      </details>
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
