import { KindIcon as UiKindIcon } from "@ui/atoms/kind-icon";
import type { Tone } from "@ui/atoms/pill";
import { StatusBadge as UiStatusBadge } from "@ui/atoms/status-badge";
import { ROLE_KIND } from "@ui/lib/flow-vocabulary";
import type { StatusState } from "@ui/lib/status-vocabulary";
import { useI18n } from "@ui/lib/ui-context";
import { formatVizValue } from "@ui/lib/viz";
import { Sparkline as UiSparkline } from "@ui/molecules/charts";
import { DashboardGrid } from "@ui/molecules/dashboard-grid";
import { Meter as UiMeter, MeterList as UiMeterList } from "@ui/molecules/meter";
import { StatRow as UiStatRow, StatTile as UiStatTile } from "@ui/molecules/stat-tile";
import { GraphDiagram } from "@ui/organisms/graph-diagram";
import { SpanTimeline } from "@ui/organisms/span-timeline";
import { Timeline as EventTimeline } from "@ui/organisms/timeline";
import type { ReactNode } from "react";
import { assertNever } from "../cards/kinds.ts";
import {
  Dashboard,
  Graph,
  KindIcon,
  Meter,
  MeterList,
  RoleIcon,
  Sparkline,
  StatRow,
  StatTile,
  StatusBadge,
  Timeline,
} from "../catalog/subkit.ts";
import {
  DashboardDataSchema,
  EntityKindSchema,
  GraphDataSchema,
  MeterListSchema,
  MeterSchema,
  RoleSchema,
  type SparklineData,
  SparklineSchema,
  StatListSchema,
  StatSchema,
  StatusSchema,
  type TimelineData,
  TimelineDataSchema,
  type VizBlock,
} from "../catalog/viz.ts";
import { useLabels, useText, useValue } from "./context.tsx";
import { entry, type RegistryEntry } from "./registry.tsx";
import {
  ChartFigure,
  DataTableFigure,
  FlowFigure,
  Pending,
  useData,
} from "./subkit-components.tsx";

const STATUS_TONE = {
  preparing: "info",
  running: "info",
  you: "info",
  service: "warning",
  done: "success",
  failed: "danger",
  stopped: "neutral",
} as const satisfies Record<StatusState, Tone>;

export function SparklineFigure({ sparkline }: { sparkline: SparklineData }) {
  const { t, lang } = useI18n();
  const first = sparkline.values[0] ?? 0;
  const last = sparkline.values[sparkline.values.length - 1] ?? 0;
  const fmt = (value: number) => formatVizValue(value, lang, sparkline, true);
  return (
    <figure className="flex min-w-0 items-center gap-3">
      <figcaption className="min-w-0 shrink truncate text-xs text-muted-foreground">
        {sparkline.label}
      </figcaption>
      <UiSparkline
        data={sparkline.values}
        emphasis
        className="h-6 min-w-16 flex-1"
        label={`${sparkline.label}: ${t.viz.trend(fmt(first), fmt(last))}`}
      />
      <span className="shrink-0 text-sm font-semibold">{fmt(last)}</span>
    </figure>
  );
}

export function TimelineFigure({ timeline, label }: { timeline: TimelineData; label: string }) {
  const { lang, fmt } = useI18n();
  const events = timeline.events ?? [];
  if ((timeline.spans ?? []).length > 0)
    return <SpanTimeline spans={timeline.spans ?? []} marks={events} label={label} />;
  return (
    <section aria-label={label} className="min-w-0">
      <EventTimeline
        lang={lang}
        time={fmt}
        items={[...events]
          .sort((a, b) => b.at.localeCompare(a.at))
          .map((event) => ({
            id: event.id,
            at: event.at,
            tone: event.status ? STATUS_TONE[event.status] : "neutral",
            content: (
              <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
                <span className="min-w-0 break-words">{event.label}</span>
                {event.status ? <UiStatusBadge state={event.status} /> : null}
              </div>
            ),
          }))}
      />
    </section>
  );
}

export function VizBlockFigure({ block }: { block: VizBlock }): ReactNode {
  switch (block.type) {
    case "stats":
      return <UiStatRow stats={block.stats} />;
    case "meters":
      return <UiMeterList meters={block.meters} />;
    case "sparkline":
      return <SparklineFigure sparkline={block.sparkline} />;
    case "chart":
      return <ChartFigure chart={block.chart} />;
    case "table":
      return <DataTableFigure table={block.table} />;
    case "graph":
      return (
        <figure className="flex min-w-0 flex-col gap-2">
          <figcaption className="text-sm font-semibold">{block.title}</figcaption>
          <GraphDiagram nodes={block.graph.nodes} edges={block.graph.edges} label={block.title} />
        </figure>
      );
    case "timeline":
      return (
        <figure className="flex min-w-0 flex-col gap-2">
          <figcaption className="text-sm font-semibold">{block.title}</figcaption>
          <TimelineFigure timeline={block.timeline} label={block.title} />
        </figure>
      );
    case "flow":
      return <FlowFigure steps={block.steps} label={block.title} />;
    case "text":
      return <p className="whitespace-pre-line text-sm">{block.markdown}</p>;
    default:
      return assertNever(block);
  }
}

const StatTileView = entry(StatTile, ({ node, scope }) => {
  const labels = useLabels();
  const stat = useData(StatSchema, node.stat, scope);
  return stat ? <UiStatTile stat={stat} /> : <Pending label={labels.loading} />;
});

const StatRowView = entry(StatRow, ({ node, scope }) => {
  const labels = useLabels();
  const label = useText(node.label ?? "", scope);
  const stats = useData(StatListSchema, node.stats, scope);
  return stats ? (
    <UiStatRow stats={stats} label={label || undefined} />
  ) : (
    <Pending label={labels.loading} />
  );
});

const MeterView = entry(Meter, ({ node, scope }) => {
  const labels = useLabels();
  const meter = useData(MeterSchema, node.meter, scope);
  return meter ? <UiMeter meter={meter} /> : <Pending label={labels.loading} />;
});

const MeterListView = entry(MeterList, ({ node, scope }) => {
  const labels = useLabels();
  const label = useText(node.label ?? "", scope);
  const meters = useData(MeterListSchema, node.meters, scope);
  return meters ? (
    <UiMeterList meters={meters} label={label || undefined} />
  ) : (
    <Pending label={labels.loading} />
  );
});

const SparklineView = entry(Sparkline, ({ node, scope }) => {
  const labels = useLabels();
  const sparkline = useData(SparklineSchema, node.sparkline, scope);
  return sparkline ? <SparklineFigure sparkline={sparkline} /> : <Pending label={labels.loading} />;
});

const KindIconView = entry(KindIcon, ({ node, scope }) => {
  const kind = EntityKindSchema.safeParse(useValue(node.kind, scope));
  const label = useText(node.label ?? "", scope);
  return (
    <UiKindIcon
      kind={kind.success ? kind.data : "plug"}
      shape={node.shape ?? "square"}
      label={label || undefined}
    />
  );
});

const RoleIconView = entry(RoleIcon, ({ node, scope }) => {
  const { t } = useI18n();
  const role = RoleSchema.safeParse(useValue(node.role, scope));
  const label = useText(node.label ?? "", scope);
  if (!role.success) return null;
  return (
    <UiKindIcon
      kind={ROLE_KIND[role.data]}
      token={role.data}
      label={label || t.flow.role[role.data]}
    />
  );
});

const StatusBadgeView = entry(StatusBadge, ({ node, scope }) => {
  const status = StatusSchema.safeParse(useValue(node.status, scope));
  const detail = useText(node.detail ?? "", scope);
  if (!status.success) return null;
  return <UiStatusBadge state={status.data} detail={detail || undefined} />;
});

const GraphView = entry(Graph, ({ node, scope }) => {
  const labels = useLabels();
  const { t } = useI18n();
  const label = useText(node.label, scope);
  const graph = useData(GraphDataSchema, node.graph, scope);
  if (!graph) return <Pending label={labels.loading} />;
  return <GraphDiagram nodes={graph.nodes} edges={graph.edges} label={label || t.viz.graph} />;
});

const TimelineView = entry(Timeline, ({ node, scope }) => {
  const labels = useLabels();
  const { t } = useI18n();
  const label = useText(node.label, scope);
  const timeline = useData(TimelineDataSchema, node.timeline, scope);
  if (!timeline) return <Pending label={labels.loading} />;
  return <TimelineFigure timeline={timeline} label={label || t.viz.timeline} />;
});

const DashboardView = entry(Dashboard, ({ node, scope }) => {
  const labels = useLabels();
  const dashboard = useData(DashboardDataSchema, node.dashboard, scope);
  if (!dashboard) return <Pending label={labels.loading} />;
  return (
    <DashboardGrid
      title={dashboard.title}
      tiles={dashboard.tiles.map((tile, index) => ({
        id: `${tile.block.type}-${index}`,
        span: tile.span,
        bare: tile.block.type === "stats",
        content: <VizBlockFigure block={tile.block} />,
      }))}
    />
  );
});

export const VIZ_REGISTRY: readonly RegistryEntry[] = [
  StatTileView,
  StatRowView,
  MeterView,
  MeterListView,
  SparklineView,
  KindIconView,
  RoleIconView,
  StatusBadgeView,
  GraphView,
  TimelineView,
  DashboardView,
];
