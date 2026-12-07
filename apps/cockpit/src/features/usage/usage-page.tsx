import { useQuery } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import { IconTile } from "@ui/atoms/icon-tile";
import { Panel } from "@ui/atoms/pill";
import { Skeleton } from "@ui/atoms/skeleton";
import { useUi } from "@ui/lib/ui-context";
import { ErrorNotice } from "@ui/molecules/error-notice";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@ui/molecules/tabs";
import { Coins } from "lucide-react";
import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { apiCall } from "@/api/call";
import { absolute, settingsHref } from "@/app/links";
import { useSession } from "@/app/session";
import { ActionMenu } from "@/components/cockpit/patterns/action-menu";
import { TopPageHeader } from "@/components/cockpit/patterns/page-header";
import { Screen } from "@/components/cockpit/patterns/screen";
import { SectionHeading } from "@/components/cockpit/patterns/section";
import { ForbiddenState } from "@/components/failure-state";
import {
  isStatsWindow,
  usageWindowFromUrl,
  usageWindowSearch,
  type WindowBounds,
  windowBounds,
} from "@/features/usage/model/operations-figures";
import {
  AREAS,
  AXIS_WIDTH,
  axisNumber,
  lastDays,
  type UsageTab,
  usageSearch,
  usageTab,
  usageView,
} from "@/features/usage/model/usage";
import { budgetSummary, windowCost } from "@/features/usage/model/usage-model";
import { useI18n } from "@/lib/i18n-context";
import { UsageBreakdown } from "./breakdown";
import { CurrencyDialog, ExportDialog } from "./dialogs";
import { readOnlySpendPanel, spendPanel, usdFormatter } from "./spend-model";
import { SpendPanelView } from "./spend-panel";
import { useSpend } from "./use-spend";

type UsageDialog = "currency" | "export" | null;

const OVERVIEW_GRID = "grid gap-4 min-[1180px]:grid-cols-[minmax(0,1fr)_280px]";
const PANEL_HEAD = "mb-4 flex items-center gap-3";
const CHART = "h-48";
const TOTALS = "mt-4 flex flex-wrap gap-x-6 gap-y-1 text-sm";

function ChartPanelHeadSkeleton({ legend = false }: { legend?: boolean }) {
  return (
    <div aria-hidden className={`${PANEL_HEAD} flex-wrap`}>
      <Skeleton className="size-7 rounded-lg" />
      <Skeleton className="h-6 w-40" />
      {legend ? (
        <span className="ml-auto flex gap-4">
          {AREAS.map((k) => (
            <Skeleton key={k} className="h-4 w-14" />
          ))}
        </span>
      ) : null}
    </div>
  );
}

function replaceSearch(search: string) {
  window.history.replaceState(
    window.history.state,
    "",
    `${window.location.pathname}${search}${window.location.hash}`,
  );
}

const axis = { fontSize: 12, fill: "var(--color-muted-foreground)" };
const tip = {
  contentStyle: {
    background: "var(--color-popover)",
    border: "1px solid var(--color-border)",
    borderRadius: 8,
    fontSize: 12,
    color: "var(--color-popover-foreground)",
  },
  cursor: { fill: "var(--color-muted)", opacity: 0.5 },
};
const AREA_COLOR = {
  workflow: "var(--color-accent)",
  chat: "var(--color-chart-2)",
  other: "var(--color-muted-foreground)",
} as const;

export function UsagePage() {
  const { permissions } = useSession();
  if (!permissions.includes("stats:read"))
    return (
      <Screen testId="usage-page">
        <ForbiddenState />
      </Screen>
    );
  return <UsageScreen />;
}

function UsageScreen() {
  const { t, locale } = useI18n();
  const session = useSession();
  const canWriteSettings = session.permissions.includes("settings:write");
  const canWriteGlobal = canWriteSettings && session.permissions.includes("settings:write:global");
  const { now } = useUi();
  const search = useRouterState({ select: (state) => state.location.searchStr });
  const [tab, setTab] = useState<UsageTab>(() => {
    const first = usageTab(search);
    if (new URLSearchParams(search).has("view")) replaceSearch(usageSearch(search, first));
    return first;
  });
  const chooseTab = (next: string) => {
    const value: UsageTab = next === "breakdown" ? "breakdown" : "overview";
    setTab(value);
    replaceSearch(usageSearch(window.location.search, value));
  };
  const [bounds, setBounds] = useState<WindowBounds>(() =>
    windowBounds(usageWindowFromUrl(search)),
  );
  const chooseWindow = (next: string) => {
    if (!isStatsWindow(next)) return;
    setBounds(windowBounds(next));
    replaceSearch(usageWindowSearch(window.location.search, next));
  };
  const [dialog, setDialog] = useState<UsageDialog>(null);
  const span = useMemo(() => lastDays(new Date(now())), [now]);
  const stats = useQuery({
    queryKey: ["usage", "30d", span.from.slice(0, 10)],
    queryFn: () =>
      apiCall("get", "/v1/stats/llm", {
        query: {
          bucket: "day",
          from: span.from,
          to: span.to,
          tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
          group_by: "flow",
        },
      }),
  });
  const status = useQuery({
    queryKey: ["usage-status"],
    queryFn: () => apiCall("get", "/v1/status", {}),
  });
  const summary = useMemo(() => budgetSummary(status.data), [status.data]);
  const spend = useSpend();
  const spendMoney = useMemo(
    () => usdFormatter(locale, spend.spend?.currency),
    [locale, spend.spend?.currency],
  );
  const view = useMemo(() => (stats.data ? usageView(stats.data, span) : null), [stats.data, span]);
  const fmt = useMemo(() => {
    const tag = locale === "de" ? "de-DE" : "en-US";
    const money = new Intl.NumberFormat(tag, {
      style: "currency",
      currency: windowCost(stats.data)?.currency ?? "USD",
    });
    const count = new Intl.NumberFormat(tag);
    return {
      money: (v: number) => money.format(v),
      count: (v: number) => count.format(Math.round(v)),
    };
  }, [locale, stats.data]);
  const value = (v: number) => (view?.measure === "tokens" ? fmt.count(v) : fmt.money(v));
  const dayLabel = new Intl.DateTimeFormat(locale === "de" ? "de-DE" : "en-US", {
    day: "2-digit",
    month: "2-digit",
  });
  const data = (view?.days ?? []).map((d) => ({ ...d, day: dayLabel.format(d.at) }));
  const axisTick = axisNumber(locale === "de" ? "de-DE" : "en-US");
  const perDay = t(view?.measure === "tokens" ? "us.perDayTokens" : "us.perDay");
  const spendView = (
    <SpendPanelView
      panel={readOnlySpendPanel(spendPanel(spend.spend))}
      loading={spend.loading}
      failed={spend.failed}
      onRetry={spend.retry}
      usd={spendMoney}
      intent={null}
      saving={false}
      saveError={null}
      onRaise={() => {}}
      onContinue={() => {}}
    />
  );
  return (
    <Screen testId="usage-page">
      <TopPageHeader
        title={t("nav.usage")}
        action={
          <ActionMenu
            alwaysMenu
            testId="usage-settings-menu"
            label={t("kn.pageMenu")}
            items={[
              {
                label: t("usage.export.open"),
                onSelect: () => setDialog("export"),
                testId: "usage-export",
              },
              ...(canWriteSettings
                ? [
                    {
                      label: t("usage.hint.adjustBudget"),
                      onSelect: () =>
                        window.location.assign(absolute(settingsHref(null, { area: "usage" }))),
                      testId: "usage-menu-budget",
                    },
                    {
                      label: t("usage.currency.action"),
                      onSelect: () => setDialog("currency"),
                      testId: "usage-menu-currency",
                    },
                  ]
                : []),
            ]}
          />
        }
      />
      <Tabs value={tab} onValueChange={chooseTab} className="min-w-0">
        <TabsList className="mb-6">
          <TabsTrigger data-testid="usage-tab-overview" value="overview">
            {t("us.tab.overview")}
          </TabsTrigger>
          <TabsTrigger data-testid="usage-tab-breakdown" value="breakdown">
            {t("us.details")}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="overview" className="mt-0">
          {!view ? (
            stats.isError ? (
              <ErrorNotice
                kind="pageFailed"
                rows={[]}
                primary={{ label: t("kn.retry"), onClick: () => void stats.refetch() }}
              />
            ) : (
              <div
                role="status"
                aria-busy="true"
                className="flex flex-col"
                data-testid="usage-overview-loading"
              >
                <span className="sr-only">{t("platform.inProgress")}</span>
                <div className={OVERVIEW_GRID}>
                  <Panel>
                    <ChartPanelHeadSkeleton />
                    <Skeleton className={CHART} />
                    <div aria-hidden className={TOTALS}>
                      <Skeleton className="h-5 w-28" />
                      <Skeleton className="h-5 w-28" />
                    </div>
                  </Panel>
                  {spendView}
                </div>
                <Panel className="mt-4">
                  <ChartPanelHeadSkeleton legend />
                  <Skeleton className={CHART} />
                </Panel>
              </div>
            )
          ) : (
            <>
              <div className={OVERVIEW_GRID}>
                <Panel>
                  <div className={PANEL_HEAD}>
                    <IconTile icon={Coins} size="sm" />
                    <SectionHeading>{perDay}</SectionHeading>
                  </div>
                  <div className={CHART} role="img" aria-label={perDay}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
                        <CartesianGrid vertical={false} stroke="var(--color-border)" />
                        <XAxis
                          dataKey="day"
                          tick={axis}
                          tickLine={false}
                          axisLine={false}
                          interval={4}
                        />
                        <YAxis
                          tick={axis}
                          tickLine={false}
                          axisLine={false}
                          width={AXIS_WIDTH}
                          tickFormatter={axisTick}
                        />
                        <Tooltip
                          {...tip}
                          formatter={(v) => (typeof v === "number" ? value(v) : undefined)}
                        />
                        <Bar
                          dataKey="cost"
                          name={perDay}
                          fill="var(--color-accent)"
                          radius={[4, 4, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className={TOTALS}>
                    <span>
                      {t("us.total")}: <span className="font-mono">{value(view.total)}</span>
                    </span>
                    <span>
                      {t("us.avg")}: <span className="font-mono">{value(view.avg)}</span>
                    </span>
                  </div>
                </Panel>
                {spendView}
              </div>
              <Panel className="mt-4">
                <div className={`${PANEL_HEAD} flex-wrap`}>
                  <IconTile icon={Coins} size="sm" />
                  <SectionHeading className="flex-1">{t("us.byArea")}</SectionHeading>
                  <ul className="flex flex-wrap gap-4 text-xs">
                    {AREAS.map((k) => (
                      <li key={k} className="flex items-center gap-2">
                        <span
                          aria-hidden
                          className="size-2 rounded-sm"
                          style={{ background: AREA_COLOR[k] }}
                        />
                        {t(`us.area.${k}`)}
                      </li>
                    ))}
                  </ul>
                </div>
                <div className={CHART} role="img" aria-label={t("us.byArea")}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
                      <CartesianGrid vertical={false} stroke="var(--color-border)" />
                      <XAxis
                        dataKey="day"
                        tick={axis}
                        tickLine={false}
                        axisLine={false}
                        interval={4}
                      />
                      <YAxis
                        tick={axis}
                        tickLine={false}
                        axisLine={false}
                        width={AXIS_WIDTH}
                        tickFormatter={axisTick}
                      />
                      <Tooltip
                        {...tip}
                        formatter={(v) => (typeof v === "number" ? value(v) : undefined)}
                      />
                      {AREAS.map((k, i) => (
                        <Bar
                          key={k}
                          dataKey={k}
                          name={t(`us.area.${k}`)}
                          stackId="a"
                          fill={AREA_COLOR[k]}
                          {...(i === AREAS.length - 1
                            ? { radius: [4, 4, 0, 0] as [number, number, number, number] }
                            : {})}
                        />
                      ))}
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Panel>
            </>
          )}
        </TabsContent>
        <TabsContent value="breakdown" className="mt-0">
          {tab === "breakdown" && (
            <UsageBreakdown bounds={bounds} chooseWindow={chooseWindow} budget={summary} />
          )}
        </TabsContent>
      </Tabs>
      {dialog === "currency" && (
        <CurrencyDialog
          open
          onOpenChange={(open) => (open ? undefined : setDialog(null))}
          canWriteGlobal={canWriteGlobal}
          tenantId={session.tenant.id}
        />
      )}
      {dialog === "export" && (
        <ExportDialog
          open
          onOpenChange={(open) => (open ? undefined : setDialog(null))}
          bounds={bounds}
        />
      )}
    </Screen>
  );
}
