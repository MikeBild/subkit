import { Skeleton } from "@ui/atoms/skeleton";
import { useState } from "react";
import { Button, Loadable, SectionHeading, SectionSubheading } from "@/components/cockpit/patterns";
import { useI18n } from "@/lib/i18n-context";
import { ruleCoverageLines } from "./external-approvals-model";
import { type Rule, useExternalApprovals } from "./use-external-approvals";

type Target = Omit<Rule, "mode">;

const PANEL = "mt-6 flex flex-col gap-3";
const HELP = "text-sm text-muted-foreground";
const SEARCH = "w-full rounded-md border bg-background px-3 py-2 text-sm";
const RULE_ROW = "flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b py-2";
const RULE_SELECT = "min-w-0 rounded-md border bg-background px-2 py-1 text-sm";

export function ExternalApprovalsSkeleton({ rows = 4 }: { rows?: number }) {
  const { t } = useI18n();
  return (
    <section className={PANEL} data-slot="external-approvals-skeleton">
      <SectionHeading>{t("workspace.approvals.title")}</SectionHeading>
      <p className={HELP}>{t("workspace.approvals.help")}</p>
      <div aria-hidden className={SEARCH}>
        <Skeleton className="h-5 w-48" />
      </div>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} aria-hidden className={RULE_ROW}>
          <Skeleton className={index % 2 ? "h-5 w-24" : "h-5 w-36"} />
          <div className={RULE_SELECT}>
            <Skeleton className="h-5 w-28" />
          </div>
        </div>
      ))}
    </section>
  );
}

export function RuleCoverage({
  rules,
  connectorName,
  uses,
}: {
  rules: readonly Rule[];
  connectorName: (id: string) => string | undefined;
  uses: Readonly<Record<string, number>>;
}) {
  const { t } = useI18n();
  if (rules.length === 0) return null;
  return (
    <div className="flex flex-col gap-1" data-testid="external-approvals-coverage">
      <SectionSubheading>{t("workspace.approvals.covers.title")}</SectionSubheading>
      <p className={HELP}>{t("workspace.approvals.covers.help")}</p>
      <ul className="flex flex-col divide-y">
        {ruleCoverageLines(rules, connectorName, uses, t).map((line) => (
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
          </li>
        ))}
      </ul>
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
  if (!view)
    return query.isError ? (
      <p role="status">{t("workspace.approvals.loadFailed")}</p>
    ) : (
      <Loadable loading skeleton={<ExternalApprovalsSkeleton />}>
        {null}
      </Loadable>
    );
  const current = draft ?? { revision: view.revision, rules: view.rules, adopt: [] };
  const row = (label: string, target: Target) => {
    const matches = (r: Rule) =>
      r.area === target.area &&
      r.connector_id === target.connector_id &&
      r.operation === target.operation;
    const selected = current.rules.find(matches);
    const parents = [
      ...(target.operation ? [{ ...target, operation: null }] : []),
      ...(target.connector_id ? [{ ...target, connector_id: null, operation: null }] : []),
      { area: "workspace", connector_id: null, operation: null },
    ];
    const inherited = parents
      .map((parent) =>
        current.rules.find(
          (r) =>
            r.area === parent.area &&
            r.connector_id === parent.connector_id &&
            r.operation === parent.operation,
        ),
      )
      .find(Boolean);
    const standard =
      inherited?.mode === "allow" && target.area !== "workspace"
        ? t("workspace.approvals.inheritAllow")
        : t("workspace.approvals.inheritAsk");
    return (
      <label key={label} className={RULE_ROW}>
        <span className="min-w-0 flex-1 basis-32 break-words">{label}</span>
        <select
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
  return (
    <section className={PANEL}>
      <SectionHeading>{t("workspace.approvals.title")}</SectionHeading>
      <p className={HELP}>{t("workspace.approvals.help")}</p>
      <RuleCoverage
        rules={view.rules}
        connectorName={(id) => view.catalog.find((c) => c.id === id)?.name}
        uses={view.uses ?? {}}
      />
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
                        placeholder="POST /…"
                        title={`POST ${c.origin ?? "https://example.com"}/…`}
                        value={manual[c.id] ?? ""}
                        onChange={(e) => setManual({ ...manual, [c.id]: e.target.value })}
                      />
                      <Button
                        data-testid="external-approvals-add-action"
                        variant="outline"
                        size="sm"
                        type="button"
                        disabled={!manual[c.id]?.trim()}
                        onClick={() => {
                          const value = manual[c.id]!.trim();
                          setExtra({ ...extra, [c.id]: [...(extra[c.id] ?? []), value] });
                          setManual({ ...manual, [c.id]: "" });
                        }}
                      >
                        {t("workspace.approvals.add")}
                      </Button>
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
      {save.isSuccess && !draft && <p role="status">{t("workspace.approvals.saved")}</p>}
      {save.isError && (
        <p role="alert">
          {t("workspace.approvals.saveFailed")}{" "}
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
