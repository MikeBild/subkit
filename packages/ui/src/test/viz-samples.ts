import type { GraphEdge, GraphNode } from "../lib/graph-layout";
import type { TimeMark, TimeSpan } from "../lib/time-scale";
import type { VizChartSpec } from "../lib/viz";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun"];
const series = (name: string, values: number[], mark?: "bar" | "line") => ({
  name,
  data: values.map((value, index) => ({ label: MONTHS[index] ?? String(index), value })),
  ...(mark ? { mark } : {}),
});

export const VIZ_BAR = {
  type: "bar",
  title: "Runs per month",
  categories: MONTHS,
  series: [
    series("Succeeded", [120, 135, 160, 150, 190, 210]),
    series("Failed", [8, 12, 5, 9, 4, 6]),
  ],
} satisfies VizChartSpec;

export const VIZ_DAYS = Array.from({ length: 90 }, (_, index) => {
  const date = new Date(Date.UTC(2026, 8, 7 + index)).toISOString().slice(0, 10);
  return { date, value: Math.round(40 + 30 * Math.sin(index / 6) + (index % 7) * 3) };
});

export const VIZ_SAMPLES = {
  bar: VIZ_BAR,
  stacked: { ...VIZ_BAR, title: "Runs per month, stacked", stacked: true },
  horizontal: {
    type: "bar",
    title: "Cost by connector",
    horizontal: true,
    format: { style: "currency", currency: "EUR" },
    categories: ["GitHub", "Gmail", "Notion", "Slack", "HubSpot"],
    series: [
      {
        name: "Cost",
        data: [
          { label: "GitHub", value: 42.5 },
          { label: "Gmail", value: 18.2 },
          { label: "Notion", value: 31 },
          { label: "Slack", value: 9.9 },
          { label: "HubSpot", value: 64.3 },
        ],
      },
    ],
  },
  line: {
    type: "line",
    title: "Daily runs",
    dates: true,
    categories: VIZ_DAYS.map((day) => day.date),
    series: [
      { name: "Runs", data: VIZ_DAYS.map((day) => ({ label: day.date, value: day.value })) },
    ],
  },
  area: {
    type: "area",
    title: "Tokens per month",
    unit: "tokens",
    categories: MONTHS,
    series: [series("Input", [42000, 51000, 48000, 60000, 72000, 69000])],
  },
  combo: {
    type: "combo",
    title: "Runs and failures",
    categories: MONTHS,
    series: [
      series("Runs", [120, 135, 160, 150, 190, 210], "bar"),
      series("Failures", [8, 12, 5, 9, 4, 6], "line"),
    ],
  },
  pie: {
    type: "pie",
    title: "Runs by trigger",
    segments: [
      { label: "Schedule", value: 420 },
      { label: "Webhook", value: 310 },
      { label: "Chat", value: 120 },
    ],
  },
  donut: {
    type: "donut",
    title: "Spend by model",
    format: { style: "currency", currency: "USD" },
    segments: ["Opus", "Sonnet", "Haiku", "Embed", "Vision", "Audio", "Other API", "Search"].map(
      (label, index) => ({ label, value: 100 - index * 11 }),
    ),
  },
  scatter: {
    type: "scatter",
    title: "Duration vs. size",
    xLabel: "Rows",
    yLabel: "Duration",
    format: { style: "duration" },
    series: [
      {
        name: "Imports",
        points: Array.from({ length: 40 }, (_, i) => ({
          x: i * 25,
          y: 300 + i * 40 + (i % 5) * 90,
        })),
      },
      {
        name: "Exports",
        points: Array.from({ length: 30 }, (_, i) => ({
          x: i * 30,
          y: 200 + i * 25 + (i % 3) * 60,
        })),
      },
    ],
  },
  histogram: {
    type: "histogram",
    title: "Run durations",
    format: { style: "duration" },
    values: Array.from({ length: 300 }, (_, i) => 400 + ((i * 7919) % 2600)),
  },
  calendar: { type: "calendar", title: "Runs per day", days: VIZ_DAYS },
  heatmap: {
    type: "heatmap",
    title: "Runs by weekday and hour",
    rows: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    columns: Array.from({ length: 24 }, (_, h) => String(h).padStart(2, "0")),
    values: Array.from({ length: 7 }, (_, d) =>
      Array.from({ length: 24 }, (_, h) =>
        d > 4 ? null : Math.round(10 * Math.exp(-((h - 10) ** 2) / 18)),
      ),
    ),
  },
  funnel: {
    type: "funnel",
    title: "Signup funnel",
    stages: [
      { label: "Visited", value: 12400 },
      { label: "Signed up", value: 3100 },
      { label: "Connected a tool", value: 1400 },
      { label: "First run", value: 920 },
      { label: "Paid", value: 210 },
    ],
  },
} satisfies Record<string, VizChartSpec>;

export const GRAPH_SAMPLE = {
  nodes: [
    { id: "hook", label: "Webhook", role: "trigger", kind: "event" },
    { id: "github", label: "GitHub issues", role: "read", kind: "github" },
    { id: "crm", label: "HubSpot contacts", role: "read", kind: "crm" },
    { id: "classify", label: "Classify request", role: "compute", kind: "ai", status: "running" },
    { id: "approve", label: "Approval", role: "compute", kind: "approval", status: "you" },
    { id: "slack", label: "Post to Slack", role: "write", kind: "chat" },
    { id: "mail", label: "Reply by mail", role: "write", kind: "mail" },
  ],
  edges: [
    { from: "hook", to: "github" },
    { from: "hook", to: "crm" },
    { from: "github", to: "classify" },
    { from: "crm", to: "classify" },
    { from: "classify", to: "approve", label: "needs review" },
    { from: "approve", to: "slack" },
    { from: "approve", to: "mail" },
  ],
} satisfies { nodes: GraphNode[]; edges: GraphEdge[] };

export const STATE_MACHINE = {
  nodes: [
    { id: "draft", label: "Draft" },
    { id: "review", label: "In review", status: "you" },
    { id: "live", label: "Live", status: "done" },
    { id: "paused", label: "Paused", status: "stopped" },
  ],
  edges: [
    { from: "draft", to: "review", label: "submit" },
    { from: "review", to: "draft", label: "changes" },
    { from: "review", to: "live", label: "approve" },
    { from: "live", to: "paused", label: "pause" },
    { from: "paused", to: "live", label: "resume" },
  ],
} satisfies { nodes: GraphNode[]; edges: GraphEdge[] };

export const SPAN_SAMPLE = {
  spans: [
    {
      id: "a",
      lane: "Invoice export",
      label: "Run 41",
      start: "2026-12-04T06:00:00Z",
      end: "2026-12-04T06:20:00Z",
      status: "done",
    },
    {
      id: "b",
      lane: "Invoice export",
      label: "Run 42",
      start: "2026-12-04T12:00:00Z",
      end: "2026-12-04T12:45:00Z",
      status: "failed",
    },
    {
      id: "c",
      lane: "Support digest",
      label: "Run 7",
      start: "2026-12-04T08:00:00Z",
      end: "2026-12-04T09:30:00Z",
      status: "done",
    },
    {
      id: "d",
      lane: "Release notes, weekly summary for all customers",
      label: "Run 3",
      start: "2026-12-04T15:00:00Z",
      end: "2026-12-04T17:30:00Z",
      status: "running",
    },
  ],
  marks: [
    { id: "m1", at: "2026-12-04T10:00:00Z", label: "Deploy 14.9.2", status: "done" },
    { id: "m2", at: "2026-12-04T13:10:00Z", label: "Connector failing", status: "failed" },
  ],
} satisfies { spans: TimeSpan[]; marks: TimeMark[] };
