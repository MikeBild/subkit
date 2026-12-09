import { z } from "zod";

export const VIZ_LIMITS = {
  series: 6,
  scatterSeries: 3,
  categories: 500,
  points: 3000,
  segments: 50,
  scatterPoints: 500,
  histogramValues: 5000,
  calendarDays: 371,
  heatmapRows: 31,
  heatmapColumns: 48,
  funnelStages: 5,
} as const;

export const VizFormatSchema = z
  .strictObject({
    style: z.enum(["number", "currency", "percent", "duration"]).optional(),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .optional(),
    digits: z.number().int().min(0).max(4).optional(),
    compact: z.boolean().optional(),
  })
  .meta({
    description:
      "How values read: number (default), currency (ISO code, default EUR), percent (42 means 42 %), duration (milliseconds). The renderer formats by locale; never pre-format.",
  });
export type VizFormat = z.infer<typeof VizFormatSchema>;

export const valueFormatShape = {
  unit: z.string().max(16).optional(),
  format: VizFormatSchema.optional(),
};

const chartBase = {
  title: z.string().max(120),
  subtitle: z.string().max(200).optional(),
  ...valueFormatShape,
};

export const PointSchema = z.strictObject({ label: z.string(), value: z.number() });

const SeriesSchema = z.strictObject({
  name: z.string(),
  data: z.array(PointSchema).max(VIZ_LIMITS.categories),
  mark: z.enum(["bar", "line"]).optional(),
});

const PieChartSchema = z.strictObject({
  type: z.enum(["pie", "donut"]),
  ...chartBase,
  segments: z.array(PointSchema).min(1).max(VIZ_LIMITS.segments),
});

const CartesianChartSchema = z
  .strictObject({
    type: z.enum(["bar", "line", "area", "combo"]),
    ...chartBase,
    categories: z.array(z.string()).min(1).max(VIZ_LIMITS.categories),
    xLabel: z.string().optional(),
    yLabel: z.string().optional(),
    series: z.array(SeriesSchema).min(1).max(VIZ_LIMITS.series),
    stacked: z.boolean().optional(),
    horizontal: z.boolean().optional(),
    dates: z.boolean().optional(),
  })
  .refine(
    (chart) =>
      chart.series.reduce((sum, series) => sum + series.data.length, 0) <= VIZ_LIMITS.points,
    { message: `at most ${VIZ_LIMITS.points} points in total` },
  );

const ScatterChartSchema = z.strictObject({
  type: z.literal("scatter"),
  ...chartBase,
  xLabel: z.string().optional(),
  yLabel: z.string().optional(),
  xUnit: z.string().max(16).optional(),
  series: z
    .array(
      z.strictObject({
        name: z.string(),
        points: z
          .array(
            z.strictObject({ x: z.number(), y: z.number(), label: z.string().max(80).optional() }),
          )
          .max(VIZ_LIMITS.scatterPoints),
      }),
    )
    .min(1)
    .max(VIZ_LIMITS.scatterSeries),
});

const HistogramChartSchema = z.strictObject({
  type: z.literal("histogram"),
  ...chartBase,
  values: z.array(z.number()).max(VIZ_LIMITS.histogramValues),
  bins: z.number().int().min(3).max(40).optional(),
  xLabel: z.string().optional(),
});

const CalendarChartSchema = z.strictObject({
  type: z.literal("calendar"),
  ...chartBase,
  days: z
    .array(z.strictObject({ date: z.iso.date(), value: z.number() }))
    .max(VIZ_LIMITS.calendarDays),
});

const HeatmapChartSchema = z
  .strictObject({
    type: z.literal("heatmap"),
    ...chartBase,
    rows: z.array(z.string().max(40)).min(1).max(VIZ_LIMITS.heatmapRows),
    columns: z.array(z.string().max(40)).min(1).max(VIZ_LIMITS.heatmapColumns),
    values: z
      .array(z.array(z.number().nullable()).max(VIZ_LIMITS.heatmapColumns))
      .max(VIZ_LIMITS.heatmapRows),
  })
  .refine(
    (chart) =>
      chart.values.length === chart.rows.length &&
      chart.values.every((row) => row.length === chart.columns.length),
    { message: "values must have one row per row label and one cell per column label" },
  );

const FunnelChartSchema = z.strictObject({
  type: z.literal("funnel"),
  ...chartBase,
  stages: z.array(PointSchema).min(2).max(VIZ_LIMITS.funnelStages),
});

export const ChartDataSchema = z
  .discriminatedUnion("type", [
    PieChartSchema,
    CartesianChartSchema,
    ScatterChartSchema,
    HistogramChartSchema,
    CalendarChartSchema,
    HeatmapChartSchema,
    FunnelChartSchema,
  ])
  .meta({
    description:
      "A chart. bar (stacked, horizontal), line, area, combo (bars and lines on one shared axis), pie or donut (up to 6 parts, the rest folds into Other), scatter (up to 3 series), histogram (raw values, binned for you), calendar (one value per day), heatmap (rows × columns, e.g. weekday × hour), funnel (2 to 5 ordered stages).",
  });
export type ChartData = z.infer<typeof ChartDataSchema>;
export type ChartType = ChartData["type"];

export const CHART_TYPES = [
  "bar",
  "line",
  "area",
  "combo",
  "pie",
  "donut",
  "scatter",
  "histogram",
  "calendar",
  "heatmap",
  "funnel",
] as const satisfies readonly ChartType[];
