import { GRAPH_SAMPLE, SPAN_SAMPLE, VIZ_SAMPLES } from "../../../ui/src/test/viz-samples.ts";
import type { DashboardData } from "../catalog/viz.ts";

export const SAMPLE_DASHBOARD: DashboardData = {
  title: "Week 49",
  tiles: [
    {
      span: "full",
      block: {
        type: "stats",
        stats: [
          { label: "Runs", value: 1284, previous: 1100, trend: [900, 980, 1100, 1060, 1284] },
          { label: "Failed runs", value: 6, previous: 9, good: "down" },
          {
            label: "AI cost",
            value: 42.5,
            format: { style: "currency", currency: "EUR" },
            target: 50,
          },
        ],
      },
    },
    { span: 2, block: { type: "chart", chart: VIZ_SAMPLES.bar } },
    {
      block: {
        type: "meters",
        meters: [
          {
            label: "AI budget",
            value: 38,
            max: 50,
            format: { style: "currency", currency: "EUR" },
          },
          { label: "Runs this month", value: 9200, max: 10000 },
        ],
      },
    },
    {
      block: {
        type: "sparkline",
        sparkline: { label: "Daily runs", values: [40, 52, 48, 61, 58, 70] },
      },
    },
    { span: 2, block: { type: "graph", title: "Request routing", graph: GRAPH_SAMPLE } },
    {
      span: "full",
      block: {
        type: "timeline",
        title: "Runs today",
        timeline: { spans: SPAN_SAMPLE.spans, events: SPAN_SAMPLE.marks },
      },
    },
    { block: { type: "chart", chart: VIZ_SAMPLES.funnel } },
    { block: { type: "text", markdown: "Two connectors need a new sign-in." } },
  ],
};
