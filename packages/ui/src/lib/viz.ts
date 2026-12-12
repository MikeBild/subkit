export const VIZ_SLOTS = 6;
export const VIZ_SCATTER_SLOTS = 3;
export const VIZ_SEQ_STEPS = 5;

export const VIZ_COLOR = [
  "var(--viz-1)",
  "var(--viz-2)",
  "var(--viz-3)",
  "var(--viz-4)",
  "var(--viz-5)",
  "var(--viz-6)",
] as const;
export const VIZ_OTHER = "var(--viz-other)";
export const VIZ_SEQ = [
  "var(--viz-seq-1)",
  "var(--viz-seq-2)",
  "var(--viz-seq-3)",
  "var(--viz-seq-4)",
  "var(--viz-seq-5)",
] as const;

export const seriesColor = (index: number): string => VIZ_COLOR[index % VIZ_SLOTS] ?? VIZ_OTHER;

export type VizLang = "de" | "en";
export type VizFormatStyle = "number" | "currency" | "percent" | "duration";

export interface VizFormat {
  style?: VizFormatStyle | undefined;
  currency?: string | undefined;
  digits?: number | undefined;
  compact?: boolean | undefined;
}

export interface VizValueFormat {
  unit?: string | undefined;
  format?: VizFormat | undefined;
}

export interface VizPoint {
  label: string;
  value: number;
}

export interface VizSeries {
  name: string;
  data: readonly VizPoint[];
  mark?: "bar" | "line" | undefined;
}

export interface VizChartBase extends VizValueFormat {
  title: string;
  subtitle?: string | undefined;
}

export interface VizPieSpec extends VizChartBase {
  type: "pie" | "donut";
  segments: readonly VizPoint[];
}

export interface VizCartesianSpec extends VizChartBase {
  type: "bar" | "line" | "area" | "combo";
  categories: readonly string[];
  series: readonly VizSeries[];
  xLabel?: string | undefined;
  yLabel?: string | undefined;
  stacked?: boolean | undefined;
  horizontal?: boolean | undefined;
  dates?: boolean | undefined;
}

export interface VizScatterPoint {
  x: number;
  y: number;
  label?: string | undefined;
}

export interface VizScatterSpec extends VizChartBase {
  type: "scatter";
  series: readonly { name: string; points: readonly VizScatterPoint[] }[];
  xLabel?: string | undefined;
  yLabel?: string | undefined;
  xUnit?: string | undefined;
}

export interface VizHistogramSpec extends VizChartBase {
  type: "histogram";
  values: readonly number[];
  bins?: number | undefined;
  xLabel?: string | undefined;
}

export interface VizCalendarSpec extends VizChartBase {
  type: "calendar";
  days: readonly { date: string; value: number }[];
}

export interface VizHeatmapSpec extends VizChartBase {
  type: "heatmap";
  rows: readonly string[];
  columns: readonly string[];
  values: readonly (readonly (number | null)[])[];
}

export interface VizFunnelSpec extends VizChartBase {
  type: "funnel";
  stages: readonly VizPoint[];
}

export type VizChartSpec =
  | VizPieSpec
  | VizCartesianSpec
  | VizScatterSpec
  | VizHistogramSpec
  | VizCalendarSpec
  | VizHeatmapSpec
  | VizFunnelSpec;

export type VizChartType = VizChartSpec["type"];

const LOCALE = { de: "de-DE", en: "en-US" } as const satisfies Record<VizLang, string>;
export const vizLocale = (lang: VizLang): string => LOCALE[lang];

function defaultDigits(value: number): number {
  const abs = Math.abs(value);
  if (abs === 0 || Number.isInteger(value)) return 0;
  if (abs < 10) return 2;
  if (abs < 100) return 1;
  return 0;
}

function duration(ms: number, lang: VizLang): string {
  const abs = Math.abs(ms);
  const unit = (value: number, name: "millisecond" | "second" | "minute" | "hour") =>
    new Intl.NumberFormat(LOCALE[lang], {
      style: "unit",
      unit: name,
      unitDisplay: "short",
      maximumFractionDigits: name === "millisecond" ? 0 : 1,
    }).format(value);
  if (abs < 1000) return unit(ms, "millisecond");
  if (abs < 60_000) return unit(ms / 1000, "second");
  if (abs < 3_600_000) return unit(ms / 60_000, "minute");
  return unit(ms / 3_600_000, "hour");
}

export function formatVizValue(
  value: number,
  lang: VizLang,
  { unit, format }: VizValueFormat = {},
  compactHint = false,
): string {
  if (!Number.isFinite(value)) return "–";
  const style = format?.style ?? "number";
  const compact = format?.compact ?? (compactHint && Math.abs(value) >= 10_000);
  const digits = format?.digits ?? (compact ? 1 : defaultDigits(value));
  const notation = compact ? ("compact" as const) : ("standard" as const);
  switch (style) {
    case "duration":
      return duration(value, lang);
    case "currency":
      return new Intl.NumberFormat(LOCALE[lang], {
        style: "currency",
        currency: format?.currency ?? "EUR",
        notation,
        maximumFractionDigits: format?.digits ?? (compact ? 1 : 2),
      }).format(value);
    case "percent":
      return new Intl.NumberFormat(LOCALE[lang], {
        style: "unit",
        unit: "percent",
        maximumFractionDigits: digits,
      }).format(value);
    case "number": {
      const text = new Intl.NumberFormat(LOCALE[lang], {
        notation,
        maximumFractionDigits: digits,
      }).format(value);
      return unit ? `${text} ${unit}` : text;
    }
  }
}

export function vizFormatter(
  values: readonly number[],
  lang: VizLang,
  options: VizValueFormat = {},
): (value: number) => string {
  const finite = values.filter(Number.isFinite).map(Math.abs);
  const compact = options.format?.compact ?? (finite.length > 0 && Math.min(...finite) >= 10_000);
  const shared: VizValueFormat = { ...options, format: { ...options.format, compact } };
  return (value) => formatVizValue(value, lang, shared);
}

export function formatVizDate(iso: string, lang: VizLang, withYear = false): string {
  const date = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(LOCALE[lang], {
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  }).format(date);
}

export interface VizExtreme {
  series: string;
  label: string;
  value: number;
}

export interface VizStats {
  count: number;
  series: number;
  min: VizExtreme | null;
  max: VizExtreme | null;
}

function extremes(points: readonly VizExtreme[], series: number): VizStats {
  let min: VizExtreme | null = null;
  let max: VizExtreme | null = null;
  for (const point of points) {
    if (!Number.isFinite(point.value)) continue;
    if (!min || point.value < min.value) min = point;
    if (!max || point.value > max.value) max = point;
  }
  return { count: points.length, series, min, max };
}

export function chartPoints(spec: VizChartSpec): VizExtreme[] {
  switch (spec.type) {
    case "pie":
    case "donut":
      return spec.segments.map((p) => ({ series: spec.title, label: p.label, value: p.value }));
    case "funnel":
      return spec.stages.map((p) => ({ series: spec.title, label: p.label, value: p.value }));
    case "bar":
    case "line":
    case "area":
    case "combo":
      return spec.series.flatMap((s) =>
        s.data.map((p) => ({ series: s.name, label: p.label, value: p.value })),
      );
    case "scatter":
      return spec.series.flatMap((s) =>
        s.points.map((p) => ({ series: s.name, label: p.label ?? String(p.x), value: p.y })),
      );
    case "histogram":
      return spec.values.map((value, index) => ({
        series: spec.title,
        label: String(index + 1),
        value,
      }));
    case "calendar":
      return spec.days.map((d) => ({ series: spec.title, label: d.date, value: d.value }));
    case "heatmap":
      return spec.rows.flatMap((row, r) =>
        spec.columns.flatMap((column, c) => {
          const value = spec.values[r]?.[c];
          return value === null || value === undefined
            ? []
            : [{ series: row, label: column, value }];
        }),
      );
  }
}

export function chartStats(spec: VizChartSpec): VizStats {
  const series =
    spec.type === "bar" ||
    spec.type === "line" ||
    spec.type === "area" ||
    spec.type === "combo" ||
    spec.type === "scatter"
      ? spec.series.length
      : 1;
  return extremes(chartPoints(spec), series);
}

export function isEmptyChart(spec: VizChartSpec): boolean {
  return chartPoints(spec).length === 0;
}

export interface FoldedPoint extends VizPoint {
  slot: number | null;
}

export function foldSegments(points: readonly VizPoint[], other: string, max = VIZ_SLOTS) {
  const indexed = points.map((point, slot) => ({ ...point, slot }));
  if (indexed.length <= max) return indexed satisfies FoldedPoint[];
  const ranked = [...indexed].sort((a, b) => b.value - a.value);
  const keep = new Set(ranked.slice(0, max - 1).map((point) => point.slot));
  const rest = indexed.filter((point) => !keep.has(point.slot));
  const kept: FoldedPoint[] = indexed.filter((point) => keep.has(point.slot));
  return [
    ...kept,
    { label: other, value: rest.reduce((sum, point) => sum + point.value, 0), slot: null },
  ];
}

export interface HistogramBin {
  from: number;
  to: number;
  count: number;
}

export function histogramBins(values: readonly number[], bins?: number): HistogramBin[] {
  const finite = values.filter(Number.isFinite);
  if (finite.length === 0) return [];
  const min = Math.min(...finite);
  const max = Math.max(...finite);
  const count = Math.min(
    40,
    Math.max(3, Math.round(bins ?? Math.ceil(Math.log2(finite.length)) + 1)),
  );
  if (min === max) return [{ from: min, to: max, count: finite.length }];
  const width = (max - min) / count;
  const result = Array.from({ length: count }, (_, index) => ({
    from: min + index * width,
    to: index === count - 1 ? max : min + (index + 1) * width,
    count: 0,
  }));
  for (const value of finite) {
    const index = Math.min(count - 1, Math.floor((value - min) / width));
    const bin = result[index];
    if (bin) bin.count += 1;
  }
  return result;
}

export function seqStep(value: number | null | undefined, min: number, max: number): number {
  if (value === null || value === undefined || !Number.isFinite(value)) return 0;
  if (max <= min) return value > 0 ? VIZ_SEQ_STEPS : 0;
  if (value <= min && min <= 0) return 0;
  const ratio = (value - min) / (max - min);
  return Math.min(VIZ_SEQ_STEPS, Math.max(1, Math.ceil(ratio * VIZ_SEQ_STEPS)));
}

export interface CalendarCell {
  date: string;
  value: number | null;
  week: number;
  weekday: number;
}

const DAY = 86_400_000;

export function calendarCells(days: readonly { date: string; value: number }[]): CalendarCell[] {
  if (days.length === 0) return [];
  const values = new Map(days.map((day) => [day.date, day.value]));
  const times = days.map((day) => Date.parse(`${day.date}T00:00:00Z`)).filter(Number.isFinite);
  const first = Math.min(...times);
  const last = Math.max(...times);
  const weekday = (time: number) => (new Date(time).getUTCDay() + 6) % 7;
  const start = first - weekday(first) * DAY;
  const cells: CalendarCell[] = [];
  for (let time = start; time <= last; time += DAY) {
    const date = new Date(time).toISOString().slice(0, 10);
    cells.push({
      date,
      value: time < first ? null : (values.get(date) ?? null),
      week: Math.floor((time - start) / (7 * DAY)),
      weekday: weekday(time),
    });
  }
  return cells;
}

export type DeltaDirection = "up" | "down" | "flat";
export type DeltaGood = "up" | "down" | "neutral";
export type DeltaTone = "good" | "bad" | "neutral";

export function deltaOf(value: number | null, previous: number | null | undefined) {
  if (value === null || previous === null || previous === undefined) return null;
  const change = value - previous;
  const direction: DeltaDirection = change > 0 ? "up" : change < 0 ? "down" : "flat";
  const ratio = previous === 0 ? null : (change / Math.abs(previous)) * 100;
  return { change, ratio, direction };
}

export function deltaTone(direction: DeltaDirection, good: DeltaGood = "up"): DeltaTone {
  if (direction === "flat" || good === "neutral") return "neutral";
  return direction === good ? "good" : "bad";
}

export type MeterLevel = "ok" | "warning" | "danger";

export interface MeterThresholds {
  warning?: number | undefined;
  danger?: number | undefined;
}

export function meterLevel(
  value: number,
  max: number,
  thresholds: MeterThresholds = { warning: 0.8 * max, danger: max },
): MeterLevel {
  if (thresholds.danger !== undefined && value >= thresholds.danger) return "danger";
  if (thresholds.warning !== undefined && value >= thresholds.warning) return "warning";
  return "ok";
}

export const meterRatio = (value: number, max: number): number =>
  max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
