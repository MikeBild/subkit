import { Button } from "@ui/atoms/button";
import { Skeleton } from "@ui/atoms/skeleton";
import { useI18n } from "@ui/lib/ui-context";
import { cn } from "@ui/lib/utils";
import {
  chartStats,
  foldSegments,
  formatVizDate,
  formatVizValue,
  histogramBins,
  isEmptyChart,
  seriesColor,
  VIZ_OTHER,
  VIZ_SCATTER_SLOTS,
  type VizCartesianSpec,
  type VizChartSpec,
  type VizHistogramSpec,
  type VizLang,
  type VizPieSpec,
  type VizScatterSpec,
} from "@ui/lib/viz";
import { FunnelBars } from "@ui/molecules/funnel-bars";
import { HeatGrid } from "@ui/molecules/heat-grid";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@ui/molecules/table";
import { Table2 } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import {
  Area,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";

const AXIS_TICK = { fontSize: 12, fill: "var(--muted-foreground)" } as const;
const GRID = "var(--border)";
const SURFACE = "var(--card)";

type Fmt = (value: number) => string;

const clip = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

interface TipEntry {
  dataKey?: unknown;
  name?: unknown;
  value?: unknown;
  color?: string | undefined;
}

function Tip({
  active,
  payload,
  label,
  fmt,
  labelFmt,
}: {
  active?: boolean | undefined;
  payload?: readonly TipEntry[] | undefined;
  label?: string | number | undefined;
  fmt: Fmt;
  labelFmt?: ((label: string) => string) | undefined;
}) {
  if (!active || !payload?.length) return null;
  const heading = label === undefined ? "" : String(label);
  return (
    <div className="max-w-64 rounded-md border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-sm">
      {heading ? (
        <p className="mb-1 text-muted-foreground">{labelFmt ? labelFmt(heading) : heading}</p>
      ) : null}
      {payload.map((entry, index) => (
        <p key={`${String(entry.dataKey)}-${index}`} className="flex items-center gap-2">
          <span
            aria-hidden
            className="h-0.5 w-3 shrink-0 rounded-full"
            style={{ background: entry.color ?? VIZ_OTHER }}
          />
          <span className="font-semibold tabular-nums">
            {typeof entry.value === "number" ? fmt(entry.value) : String(entry.value ?? "–")}
          </span>
          <span className="truncate text-muted-foreground">{String(entry.name ?? "")}</span>
        </p>
      ))}
    </div>
  );
}

function CartesianPlot({ spec, fmt, lang }: { spec: VizCartesianSpec; fmt: Fmt; lang: VizLang }) {
  const horizontal = spec.type === "bar" && spec.horizontal === true;
  const rows = spec.categories.map((category) => {
    const row: Record<string, string | number | null> = { label: category };
    spec.series.forEach((series, index) => {
      row[`s${index}`] = series.data.find((point) => point.label === category)?.value ?? null;
    });
    return row;
  });
  const labelFmt = (label: string) => (spec.dates ? formatVizDate(label, lang, true) : label);
  const tickFmt = (label: string) => (spec.dates ? formatVizDate(label, lang) : clip(label, 14));
  const height = horizontal ? Math.max(160, spec.categories.length * 28 + 48) : 240;
  const few = spec.categories.length <= 12;
  const stacked = spec.stacked === true && (spec.type === "bar" || spec.type === "area");
  const last = spec.series.length - 1;
  const mark = (index: number) => {
    if (spec.type === "combo") return spec.series[index]?.mark ?? (index === 0 ? "bar" : "line");
    return spec.type;
  };
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart
        data={rows}
        layout={horizontal ? "vertical" : "horizontal"}
        margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
        barCategoryGap="24%"
        barGap={2}
      >
        <CartesianGrid stroke={GRID} vertical={horizontal} horizontal={!horizontal} />
        {horizontal ? (
          <>
            <XAxis type="number" tick={AXIS_TICK} tickFormatter={fmt} stroke={GRID} />
            <YAxis
              type="category"
              dataKey="label"
              width={104}
              tick={AXIS_TICK}
              tickFormatter={tickFmt}
              stroke={GRID}
              interval={0}
            />
          </>
        ) : (
          <>
            <XAxis
              dataKey="label"
              tick={AXIS_TICK}
              tickFormatter={tickFmt}
              stroke={GRID}
              interval="preserveStartEnd"
              minTickGap={16}
            />
            <YAxis tick={AXIS_TICK} tickFormatter={fmt} width={56} stroke={GRID} />
          </>
        )}
        <Tooltip
          cursor={mark(0) === "bar" ? { fill: "var(--muted)", opacity: 0.5 } : { stroke: GRID }}
          content={(props) => (
            <Tip
              active={props.active}
              payload={props.payload}
              label={props.label}
              fmt={fmt}
              labelFmt={labelFmt}
            />
          )}
        />
        {spec.series.map((series, index) => {
          const color = seriesColor(index);
          const key = `s${index}`;
          switch (mark(index)) {
            case "bar": {
              const top = !stacked || index === last;
              const radius: [number, number, number, number] = !top
                ? [0, 0, 0, 0]
                : horizontal
                  ? [0, 4, 4, 0]
                  : [4, 4, 0, 0];
              return (
                <Bar
                  key={key}
                  dataKey={key}
                  name={series.name}
                  fill={color}
                  maxBarSize={24}
                  radius={radius}
                  isAnimationActive={false}
                  {...(stacked ? { stackId: "stack", stroke: SURFACE, strokeWidth: 1 } : {})}
                />
              );
            }
            case "area":
              return (
                <Area
                  key={key}
                  dataKey={key}
                  name={series.name}
                  type="monotone"
                  stroke={color}
                  strokeWidth={2}
                  fill={color}
                  fillOpacity={0.1}
                  isAnimationActive={false}
                  connectNulls
                  {...(stacked ? { stackId: "stack" } : {})}
                />
              );
            default:
              return (
                <Line
                  key={key}
                  dataKey={key}
                  name={series.name}
                  type="monotone"
                  stroke={color}
                  strokeWidth={2}
                  dot={few ? { r: 4, fill: color, stroke: SURFACE, strokeWidth: 2 } : false}
                  activeDot={{ r: 5, stroke: SURFACE, strokeWidth: 2 }}
                  isAnimationActive={false}
                  connectNulls
                />
              );
          }
        })}
      </ComposedChart>
    </ResponsiveContainer>
  );
}

function PiePlot({ spec, fmt, other }: { spec: VizPieSpec; fmt: Fmt; other: string }) {
  const folded = foldSegments(spec.segments, other);
  return (
    <ResponsiveContainer width="100%" height={220}>
      <PieChart>
        <Tooltip
          content={(props) => (
            <Tip active={props.active} payload={props.payload} label={props.label} fmt={fmt} />
          )}
        />
        <Pie
          data={folded}
          dataKey="value"
          nameKey="label"
          innerRadius={spec.type === "donut" ? "60%" : 0}
          outerRadius="90%"
          stroke={SURFACE}
          strokeWidth={2}
          isAnimationActive={false}
        >
          {folded.map((segment) => (
            <Cell
              key={`${segment.label}-${segment.slot ?? "other"}`}
              fill={segment.slot === null ? VIZ_OTHER : seriesColor(segment.slot)}
            />
          ))}
        </Pie>
      </PieChart>
    </ResponsiveContainer>
  );
}

function ScatterPlot({ spec, fmt, lang }: { spec: VizScatterSpec; fmt: Fmt; lang: VizLang }) {
  const xFmt = (value: number) => formatVizValue(value, lang, { unit: spec.xUnit }, true);
  return (
    <ResponsiveContainer width="100%" height={260}>
      <ScatterChart margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid stroke={GRID} />
        <XAxis
          type="number"
          dataKey="x"
          name={spec.xLabel ?? "x"}
          tick={AXIS_TICK}
          tickFormatter={xFmt}
          stroke={GRID}
        />
        <YAxis
          type="number"
          dataKey="y"
          name={spec.yLabel ?? "y"}
          tick={AXIS_TICK}
          tickFormatter={fmt}
          width={56}
          stroke={GRID}
        />
        <ZAxis range={[64, 64]} />
        <Tooltip
          cursor={{ stroke: GRID }}
          content={(props) => (
            <Tip active={props.active} payload={props.payload} label={props.label} fmt={fmt} />
          )}
        />
        {spec.series.slice(0, VIZ_SCATTER_SLOTS).map((series, index) => (
          <Scatter
            key={series.name}
            name={series.name}
            data={[...series.points]}
            fill={seriesColor(index)}
            stroke={SURFACE}
            strokeWidth={2}
            isAnimationActive={false}
          />
        ))}
      </ScatterChart>
    </ResponsiveContainer>
  );
}

function HistogramPlot({
  spec,
  fmt,
  countLabel,
}: {
  spec: VizHistogramSpec;
  fmt: Fmt;
  countLabel: string;
}) {
  const rows = histogramBins(spec.values, spec.bins).map((bin) => ({
    label: `${fmt(bin.from)} – ${fmt(bin.to)}`,
    count: bin.count,
  }));
  return (
    <ResponsiveContainer width="100%" height={220}>
      <ComposedChart
        data={rows}
        margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
        barCategoryGap={1}
      >
        <CartesianGrid stroke={GRID} vertical={false} />
        <XAxis
          dataKey="label"
          tick={AXIS_TICK}
          stroke={GRID}
          interval="preserveStartEnd"
          minTickGap={24}
        />
        <YAxis tick={AXIS_TICK} width={40} stroke={GRID} allowDecimals={false} />
        <Tooltip
          cursor={{ fill: "var(--muted)", opacity: 0.5 }}
          content={(props) => (
            <Tip active={props.active} payload={props.payload} label={props.label} fmt={String} />
          )}
        />
        <Bar
          dataKey="count"
          name={countLabel}
          fill={seriesColor(0)}
          radius={[4, 4, 0, 0]}
          isAnimationActive={false}
        />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export interface VizTableData {
  columns: string[];
  rows: (string | number)[][];
}

export function vizTable(
  spec: VizChartSpec,
  fmt: Fmt,
  lang: VizLang,
  words: { category: string; value: string; count: string; other: string },
): VizTableData {
  switch (spec.type) {
    case "pie":
    case "donut":
    case "funnel": {
      const points = spec.type === "funnel" ? spec.stages : spec.segments;
      return {
        columns: [words.category, words.value],
        rows: points.map((p) => [p.label, fmt(p.value)]),
      };
    }
    case "bar":
    case "line":
    case "area":
    case "combo":
      return {
        columns: [words.category, ...spec.series.map((series) => series.name)],
        rows: spec.categories.map((category) => [
          spec.dates ? formatVizDate(category, lang, true) : category,
          ...spec.series.map((series) => {
            const value = series.data.find((point) => point.label === category)?.value;
            return value === undefined ? "–" : fmt(value);
          }),
        ]),
      };
    case "scatter":
      return {
        columns: [words.category, spec.xLabel ?? "x", spec.yLabel ?? "y"],
        rows: spec.series.flatMap((series) =>
          series.points.map((p) => [
            p.label ? `${series.name} · ${p.label}` : series.name,
            formatVizValue(p.x, lang, { unit: spec.xUnit }),
            fmt(p.y),
          ]),
        ),
      };
    case "histogram":
      return {
        columns: [words.value, words.count],
        rows: histogramBins(spec.values, spec.bins).map((bin) => [
          `${fmt(bin.from)} – ${fmt(bin.to)}`,
          bin.count,
        ]),
      };
    case "calendar":
      return {
        columns: [words.category, words.value],
        rows: spec.days.map((day) => [formatVizDate(day.date, lang, true), fmt(day.value)]),
      };
    case "heatmap":
      return {
        columns: [words.category, ...spec.columns],
        rows: spec.rows.map((row, r) => [
          row,
          ...spec.columns.map((_, c) => {
            const value = spec.values[r]?.[c];
            return value === null || value === undefined ? "–" : fmt(value);
          }),
        ]),
      };
  }
}

function VizTableView({ table, label }: { table: VizTableData; label: string }) {
  return (
    <section aria-label={label} className="min-w-0 rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            {table.columns.map((column, index) => (
              <TableHead key={`${column}-${index}`} className={index === 0 ? "" : "text-right"}>
                {column}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {table.rows.map((row, r) => (
            <TableRow key={`${String(row[0])}-${r}`}>
              {row.map((cell, c) => (
                <TableCell key={`${r}-${c}`} className={c === 0 ? "" : "text-right tabular-nums"}>
                  {cell}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}

interface LegendItem {
  name: string;
  color: string;
  line: boolean;
}

function legendOf(spec: VizChartSpec, other: string): LegendItem[] {
  switch (spec.type) {
    case "pie":
    case "donut":
      return foldSegments(spec.segments, other).map((segment) => ({
        name: segment.label,
        color: segment.slot === null ? VIZ_OTHER : seriesColor(segment.slot),
        line: false,
      }));
    case "bar":
    case "line":
    case "area":
    case "combo":
      return spec.series.length < 2
        ? []
        : spec.series.map((series, index) => ({
            name: series.name,
            color: seriesColor(index),
            line:
              spec.type === "line" ||
              (spec.type === "combo" && (series.mark ?? (index === 0 ? "bar" : "line")) === "line"),
          }));
    case "scatter":
      return spec.series.length < 2
        ? []
        : spec.series.slice(0, VIZ_SCATTER_SLOTS).map((series, index) => ({
            name: series.name,
            color: seriesColor(index),
            line: false,
          }));
    case "histogram":
    case "calendar":
    case "heatmap":
    case "funnel":
      return [];
  }
}

function Legend({ items, label }: { items: readonly LegendItem[]; label: string }) {
  if (items.length === 0) return null;
  return (
    <ul
      aria-label={label}
      className="flex min-w-0 flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"
    >
      {items.map((item, index) => (
        <li key={`${item.name}-${index}`} className="flex min-w-0 items-center gap-1.5">
          <span
            aria-hidden
            className={cn(
              "shrink-0",
              item.line ? "h-0.5 w-3 rounded-full" : "size-2.5 rounded-[3px]",
            )}
            style={{ background: item.color }}
          />
          <span className="truncate">{item.name}</span>
        </li>
      ))}
    </ul>
  );
}

function Plot({
  spec,
  fmt,
  lang,
  words,
  label,
}: {
  spec: VizChartSpec;
  fmt: Fmt;
  lang: VizLang;
  words: { other: string; count: string };
  label: string;
}): ReactNode {
  switch (spec.type) {
    case "bar":
    case "line":
    case "area":
    case "combo":
      return <CartesianPlot spec={spec} fmt={fmt} lang={lang} />;
    case "pie":
    case "donut":
      return <PiePlot spec={spec} fmt={fmt} other={words.other} />;
    case "scatter":
      return <ScatterPlot spec={spec} fmt={fmt} lang={lang} />;
    case "histogram":
      return <HistogramPlot spec={spec} fmt={fmt} countLabel={words.count} />;
    case "calendar":
    case "heatmap":
      return <HeatGrid spec={spec} label={label} />;
    case "funnel":
      return <FunnelBars spec={spec} />;
  }
}

export function VizChart({
  spec,
  className,
  initialView = "chart",
}: {
  spec: VizChartSpec | null;
  className?: string | undefined;
  initialView?: "chart" | "table";
}) {
  const { t, lang } = useI18n();
  const id = useId();
  const [view, setView] = useState(initialView);
  if (!spec)
    return (
      <div
        data-slot="viz-chart"
        aria-busy="true"
        className={cn("flex min-w-0 flex-col gap-2", className)}
      >
        <span className="sr-only">{t.viz.loading}</span>
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-56 w-full" />
      </div>
    );
  const fmt: Fmt = (value) => formatVizValue(value, lang, spec, true);
  const exact: Fmt = (value) => formatVizValue(value, lang, spec);
  const stats = chartStats(spec);
  const empty = isEmptyChart(spec);
  const summary = [
    t.viz.summary(t.viz.type[spec.type], stats.count, stats.series),
    stats.min && stats.max
      ? t.viz.range(exact(stats.min.value), exact(stats.max.value))
      : t.viz.empty,
  ].join(". ");
  const words = {
    category: t.viz.category,
    value: t.viz.value,
    count: t.viz.count,
    other: t.viz.other,
  };
  return (
    <figure
      data-slot="viz-chart"
      data-type={spec.type}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-summary`}
      className={cn("flex min-w-0 flex-col gap-3", className)}
    >
      <div className="flex min-w-0 items-start justify-between gap-2">
        <figcaption className="min-w-0">
          <span id={`${id}-title`} className="block truncate text-sm font-semibold">
            {spec.title}
          </span>
          {spec.subtitle ? (
            <span className="block truncate text-xs text-muted-foreground">{spec.subtitle}</span>
          ) : null}
        </figcaption>
        {empty ? null : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-pressed={view === "table"}
            onClick={() => setView(view === "table" ? "chart" : "table")}
            className="shrink-0"
          >
            <Table2 aria-hidden />
            {t.viz.table}
          </Button>
        )}
      </div>
      <p id={`${id}-summary`} className="sr-only">
        {summary}
      </p>
      {empty ? (
        <p className="flex h-32 items-center justify-center rounded-md border border-dashed text-xs text-muted-foreground">
          {t.viz.empty}
        </p>
      ) : view === "table" ? (
        <VizTableView
          table={vizTable(spec, exact, lang, words)}
          label={`${spec.title}: ${t.viz.table}`}
        />
      ) : (
        <>
          <div data-slot="viz-plot" className="min-w-0">
            <Plot spec={spec} fmt={fmt} lang={lang} words={words} label={summary} />
          </div>
          <Legend items={legendOf(spec, t.viz.other)} label={t.viz.legend} />
        </>
      )}
    </figure>
  );
}
