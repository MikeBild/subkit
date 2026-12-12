import { type CardChild, CardText, Chart, Field, Fields, Table } from "chat";
import {
  deltaOf,
  formatVizDate,
  formatVizValue,
  histogramBins,
  meterLevel,
} from "../../../ui/src/lib/viz.ts";
import { assertNever } from "../cards/kinds.ts";
import type { CardLabels } from "../cards/labels.ts";
import type { ChartData } from "../catalog/chart.ts";
import type { TableData } from "../catalog/values.ts";
import type {
  DashboardData,
  GraphData,
  MeterValue,
  SparklineData,
  STATUS_NAMES,
  Stat,
  TimelineData,
  VizBlock,
} from "../catalog/viz.ts";

export const CHANNEL_CHART_TITLE = 50;
export const CHANNEL_VIZ_ROWS = 20;
export const CHANNEL_VIZ_COLUMNS = 8;

const clip = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

const STATUS_MARK = {
  preparing: "○",
  running: "◐",
  you: "✋",
  service: "⏳",
  done: "✓",
  failed: "✗",
  stopped: "■",
} as const satisfies Record<(typeof STATUS_NAMES)[number], string>;

function table(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
  labels: CardLabels,
  caption?: string,
): CardChild[] {
  const columns = headers.slice(0, CHANNEL_VIZ_COLUMNS);
  const shown = rows.slice(0, CHANNEL_VIZ_ROWS);
  return [
    ...(caption ? [CardText(caption, { style: "bold" })] : []),
    Table({ headers: [...columns], rows: shown.map((row) => row.slice(0, columns.length)) }),
    ...(rows.length > shown.length
      ? [CardText(labels.result.rows(shown.length, rows.length), { style: "muted" })]
      : []),
  ];
}

export function tableChildren(data: TableData, labels: CardLabels): CardChild[] {
  return table(
    data.columns.map((column) => column.label),
    data.rows.map((row) => data.columns.map((column) => String(row[column.key] ?? ""))),
    labels,
    data.caption,
  );
}

function bars(
  title: string,
  name: string,
  points: readonly { label: string; value: number }[],
): CardChild {
  return Chart({
    title: clip(title, CHANNEL_CHART_TITLE),
    chart: {
      type: "bar",
      categories: points.map((p) => p.label),
      series: [{ name, data: [...points] }],
    },
  });
}

export function chartChildren(chart: ChartData, labels: CardLabels): CardChild[] {
  const lang = labels.locale;
  const fmt = (value: number) => formatVizValue(value, lang, chart);
  const title = clip(chart.title, CHANNEL_CHART_TITLE);
  const words = labels.viz;
  switch (chart.type) {
    case "pie":
    case "donut":
      return [Chart({ title, chart: { type: "pie", segments: chart.segments } })];
    case "bar":
    case "line":
    case "area":
    case "combo": {
      const categories = chart.dates
        ? chart.categories.map((category) => formatVizDate(category, lang))
        : chart.categories;
      const rename = new Map(
        chart.categories.map((category, i) => [category, categories[i] ?? category]),
      );
      return [
        Chart({
          title,
          chart: {
            type: chart.type === "combo" ? "bar" : chart.type,
            categories,
            series: chart.series.map((series) => ({
              name: series.name,
              data: series.data.map((p) => ({
                label: rename.get(p.label) ?? p.label,
                value: p.value,
              })),
            })),
            ...(chart.xLabel === undefined ? {} : { xLabel: chart.xLabel }),
            ...(chart.yLabel === undefined ? {} : { yLabel: chart.yLabel }),
          },
        }),
      ];
    }
    case "histogram":
      return [
        bars(
          title,
          words.count,
          histogramBins(chart.values, chart.bins).map((bin) => ({
            label: `${fmt(bin.from)} – ${fmt(bin.to)}`,
            value: bin.count,
          })),
        ),
      ];
    case "funnel":
      return [bars(title, title, chart.stages)];
    case "scatter":
      return table(
        [words.category, chart.xLabel ?? "x", chart.yLabel ?? "y"],
        chart.series.flatMap((series) =>
          series.points.map((p) => [
            p.label ? `${series.name} · ${p.label}` : series.name,
            formatVizValue(p.x, lang, { unit: chart.xUnit }),
            fmt(p.y),
          ]),
        ),
        labels,
        chart.title,
      );
    case "calendar":
      return table(
        [words.category, words.value],
        [...chart.days]
          .sort((a, b) => b.date.localeCompare(a.date))
          .map((day) => [formatVizDate(day.date, lang, true), fmt(day.value)]),
        labels,
        chart.title,
      );
    case "heatmap":
      return table(
        [words.category, ...chart.columns],
        chart.rows.map((row, r) => [
          row,
          ...chart.columns.map((_, c) => {
            const value = chart.values[r]?.[c];
            return value === null || value === undefined ? "–" : fmt(value);
          }),
        ]),
        labels,
        chart.title,
      );
    default:
      return assertNever(chart);
  }
}

function statValue(stat: Stat, labels: CardLabels): string {
  const lang = labels.locale;
  const value = stat.value === null ? "–" : formatVizValue(stat.value, lang, stat);
  const delta = deltaOf(stat.value, stat.previous);
  const change =
    delta === null
      ? ""
      : delta.ratio === null
        ? ` (${delta.direction === "up" ? "▲" : delta.direction === "down" ? "▼" : "="} ${formatVizValue(delta.change, lang, stat)})`
        : ` (${delta.direction === "up" ? "▲" : delta.direction === "down" ? "▼" : "="} ${formatVizValue(Math.abs(delta.ratio), lang, { format: { style: "percent", digits: 1 } })} ${stat.previousLabel ?? labels.viz.previous})`;
  const target =
    stat.target === undefined
      ? ""
      : ` · ${labels.viz.target} ${formatVizValue(stat.target, lang, stat)}`;
  return `${value}${change}${target}`;
}

export function statChildren(stats: readonly Stat[], labels: CardLabels): CardChild[] {
  return [
    Fields(stats.map((stat) => Field({ label: stat.label, value: statValue(stat, labels) }))),
  ];
}

function meterLine(meter: MeterValue, labels: CardLabels): string {
  const lang = labels.locale;
  const fmt = (value: number) => formatVizValue(value, lang, meter);
  const level =
    (meter.kind ?? "quota") === "quota"
      ? meterLevel(meter.value, meter.max, meter.thresholds)
      : "ok";
  const share = formatVizValue((meter.value / meter.max) * 100, lang, {
    format: { style: "percent", digits: 0 },
  });
  const mark = level === "danger" ? "✗ " : level === "warning" ? "⚠ " : "";
  return `${mark}${meter.label}: ${labels.viz.of(fmt(meter.value), fmt(meter.max))} (${share})${level === "ok" ? "" : ` · ${labels.viz.level[level]}`}`;
}

export function meterChildren(meters: readonly MeterValue[], labels: CardLabels): CardChild[] {
  return [CardText(meters.map((meter) => meterLine(meter, labels)).join("\n"))];
}

export function sparklineChildren(sparkline: SparklineData, labels: CardLabels): CardChild[] {
  const lang = labels.locale;
  const fmt = (value: number) => formatVizValue(value, lang, sparkline);
  const first = sparkline.values[0] ?? 0;
  const last = sparkline.values[sparkline.values.length - 1] ?? 0;
  return [CardText(`${sparkline.label}: ${labels.viz.trend(fmt(first), fmt(last))}`)];
}

export function graphChildren(graph: GraphData, title: string, labels: CardLabels): CardChild[] {
  const names = new Map(graph.nodes.map((node) => [node.id, node.label]));
  const lines = graph.nodes.map((node) => {
    const out = graph.edges.filter((edge) => edge.from === node.id);
    const status = node.status ? ` ${STATUS_MARK[node.status]}` : "";
    const links =
      out.length === 0
        ? labels.viz.noLinks
        : out
            .map(
              (edge) => `→ ${names.get(edge.to) ?? edge.to}${edge.label ? ` (${edge.label})` : ""}`,
            )
            .join(", ");
    return `${node.label}${status}: ${links}`;
  });
  return [CardText(title, { style: "bold" }), CardText(clip(lines.join("\n"), 1500))];
}

export function timelineChildren(
  timeline: TimelineData,
  title: string,
  labels: CardLabels,
): CardChild[] {
  const when = new Intl.DateTimeFormat(labels.locale === "de" ? "de-DE" : "en-US", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "UTC",
  });
  const at = (iso: string) => when.format(new Date(iso));
  const status = (state: keyof typeof STATUS_MARK | undefined) => (state ? STATUS_MARK[state] : "");
  const spans = (timeline.spans ?? []).map((span) => [
    span.lane,
    `${status(span.status)} ${labels.viz.span(span.label, at(span.start), at(span.end))}`.trim(),
  ]);
  const events = [...(timeline.events ?? [])]
    .sort((a, b) => b.at.localeCompare(a.at))
    .map((event) => [at(event.at), `${status(event.status)} ${event.label}`.trim()]);
  return [
    ...(spans.length > 0
      ? table([labels.viz.lane, labels.viz.timeline], spans, labels, title)
      : []),
    ...(events.length > 0
      ? table([labels.viz.timeline, labels.viz.category], events, labels, title)
      : []),
  ];
}

export function vizBlockChildren(block: VizBlock, labels: CardLabels): CardChild[] {
  switch (block.type) {
    case "stats":
      return statChildren(block.stats, labels);
    case "meters":
      return meterChildren(block.meters, labels);
    case "sparkline":
      return sparklineChildren(block.sparkline, labels);
    case "chart":
      return chartChildren(block.chart, labels);
    case "table":
      return tableChildren(block.table, labels);
    case "graph":
      return graphChildren(block.graph, block.title, labels);
    case "timeline":
      return timelineChildren(block.timeline, block.title, labels);
    case "flow":
      return [
        CardText(block.title, { style: "bold" }),
        CardText(block.steps.map((step) => step.label).join(" → ")),
      ];
    case "text":
      return [CardText(block.markdown)];
    default:
      return assertNever(block);
  }
}

export function dashboardChildren(dashboard: DashboardData, labels: CardLabels): CardChild[] {
  return [
    ...(dashboard.title ? [CardText(dashboard.title, { style: "bold" })] : []),
    ...dashboard.tiles.flatMap((tile) => vizBlockChildren(tile.block, labels)),
  ];
}
