import type { Meta, StoryObj } from "@storybook/react-vite";
import { de } from "@ui/i18n/de";
import { GRAPH_SAMPLE, SPAN_SAMPLE, STATE_MACHINE, VIZ_SAMPLES } from "@ui/test/viz-samples";
import { useMemo } from "react";
import { expect, fn, waitFor, within } from "storybook/test";
import { SAMPLE_DASHBOARD } from "../cards/viz-samples.ts";
import { SUBKIT_CATALOG_ID } from "../catalog/subkit.ts";
import { type JsonObject, toJson } from "../protocol/json-pointer.ts";
import type { AgentMessage } from "../protocol/schema.ts";
import { A2uiSurface } from "./A2uiSurface.tsx";
import { createSurfaceStore } from "./surface-store.ts";

const labels = de.catalog;
const SURFACE = "viz-demo";

function surface(
  component: { component: string; [key: string]: unknown },
  data: JsonObject,
): AgentMessage[] {
  return [
    {
      version: "1.0",
      createSurface: {
        surfaceId: SURFACE,
        catalogId: SUBKIT_CATALOG_ID,
        components: [{ ...component, id: "root" }],
      },
    },
    ...Object.entries(data).map(
      ([key, value]): AgentMessage => ({
        version: "1.0",
        updateDataModel: { surfaceId: SURFACE, path: `/${key}`, value },
      }),
    ),
  ];
}

function VizSurface({ messages, width }: { messages: readonly AgentMessage[]; width: number }) {
  const store = useMemo(() => createSurfaceStore(messages), [messages]);
  return (
    <div style={{ width }} data-testid="frame">
      <A2uiSurface store={store} surfaceId={SURFACE} onAction={fn()} />
    </div>
  );
}

const meta = {
  title: "Catalog/Visualizations",
  component: VizSurface,
  tags: ["visual"],
  args: { messages: [], width: 560 },
} satisfies Meta<typeof VizSurface>;

export default meta;
type Story = StoryObj<typeof meta>;

const renders: Story["play"] = async ({ canvasElement }) => {
  const canvas = within(canvasElement);
  await expect(canvas.queryByText(labels.validation.invalid)).toBeNull();
  await expect(canvas.queryByText(labels.loading)).toBeNull();
  await expect(canvas.queryByText(/Unbekannter Baustein|Unknown component/)).toBeNull();
  const frame = canvas.getByTestId("frame");
  await waitFor(() => expect(frame.scrollWidth).toBeLessThanOrEqual(frame.clientWidth + 1));
};

const story = (
  component: { component: string; [key: string]: unknown },
  data: JsonObject,
  width = 560,
): Story => ({ args: { messages: surface(component, data), width }, play: renders });

const chart = (spec: unknown) =>
  story({ component: "Chart", chart: { "@path": "/chart" } }, { chart: toJson(spec) });

export const StatTile = story(
  { component: "StatTile", stat: { "@path": "/stat" } },
  {
    stat: { label: "Runs this week", value: 1284, previous: 1100, trend: [900, 1010, 1100, 1284] },
  },
  280,
);
export const StatRow = story(
  { component: "StatRow", stats: { "@path": "/stats" }, label: "Week 49" },
  {
    stats: toJson(
      SAMPLE_DASHBOARD.tiles[0]?.block.type === "stats"
        ? SAMPLE_DASHBOARD.tiles[0].block.stats
        : [],
    ),
  },
);
export const Meter = story(
  { component: "Meter", meter: { "@path": "/meter" } },
  {
    meter: {
      label: "AI budget",
      value: 46,
      max: 50,
      format: { style: "currency", currency: "EUR" },
    },
  },
);
export const MeterList = story(
  { component: "MeterList", meters: { "@path": "/meters" } },
  {
    meters: [
      { label: "AI budget", value: 38, max: 50 },
      { label: "Storage", value: 5.2, max: 5, unit: "GB" },
      { label: "Onboarding", value: 3, max: 5, kind: "progress" },
    ],
  },
);
export const Sparkline = story(
  { component: "Sparkline", sparkline: { "@path": "/sparkline" } },
  { sparkline: { label: "Daily runs", values: [40, 52, 48, 61, 58, 70] } },
);
export const Icons: Story = {
  args: {
    width: 560,
    messages: [
      {
        version: "1.0",
        createSurface: {
          surfaceId: SURFACE,
          catalogId: SUBKIT_CATALOG_ID,
          components: [
            { id: "root", component: "Row", children: ["github", "vault", "role", "status"] },
            { id: "github", component: "KindIcon", kind: "github", label: "GitHub" },
            { id: "vault", component: "KindIcon", kind: "vault", shape: "circle", label: "Tresor" },
            { id: "role", component: "RoleIcon", role: "agent" },
            { id: "status", component: "StatusBadge", status: "you", detail: "Freigabe" },
          ],
        },
      },
    ],
  },
  play: async (context) => {
    await renders(context);
    const canvas = within(context.canvasElement);
    await expect(canvas.getByRole("img", { name: "GitHub" })).toBeVisible();
    await expect(canvas.getByRole("img", { name: "Agent" })).toBeVisible();
    await expect(canvas.getByText("Wartet auf dich · Freigabe")).toBeVisible();
  },
};

export const ChartBar = chart(VIZ_SAMPLES.bar);
export const ChartStacked = chart(VIZ_SAMPLES.stacked);
export const ChartHorizontal = chart(VIZ_SAMPLES.horizontal);
export const ChartLine = chart(VIZ_SAMPLES.line);
export const ChartCombo = chart(VIZ_SAMPLES.combo);
export const ChartDonut = chart(VIZ_SAMPLES.donut);
export const ChartScatter = chart(VIZ_SAMPLES.scatter);
export const ChartHistogram = chart(VIZ_SAMPLES.histogram);
export const ChartCalendar = chart(VIZ_SAMPLES.calendar);
export const ChartHeatmap = chart(VIZ_SAMPLES.heatmap);
export const ChartFunnel = chart(VIZ_SAMPLES.funnel);

export const ChartWaitingForData: Story = {
  args: { width: 560, messages: surface({ component: "Chart", chart: { "@path": "/chart" } }, {}) },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector("[aria-busy='true']")).not.toBeNull();
  },
};

export const Graph = story(
  { component: "Graph", graph: { "@path": "/graph" }, label: "Request routing" },
  { graph: toJson(GRAPH_SAMPLE) },
  768,
);
export const GraphStateMachinePhone = story(
  { component: "Graph", graph: { "@path": "/graph" }, label: "Workflow states" },
  { graph: toJson(STATE_MACHINE) },
  358,
);
export const TimelineSpans = story(
  { component: "Timeline", timeline: { "@path": "/timeline" }, label: "Runs today" },
  { timeline: toJson({ spans: SPAN_SAMPLE.spans, events: SPAN_SAMPLE.marks }) },
  768,
);
export const TimelineEvents = story(
  { component: "Timeline", timeline: { "@path": "/timeline" }, label: "Deploys" },
  { timeline: toJson({ events: SPAN_SAMPLE.marks }) },
);

const dashboard = (width: number): Story =>
  story(
    { component: "Dashboard", dashboard: { "@path": "/dashboard" } },
    { dashboard: toJson(SAMPLE_DASHBOARD) },
    width,
  );

export const DashboardPhone = dashboard(358);
export const DashboardTablet = dashboard(768);
export const DashboardDesktop = dashboard(1392);
export const DashboardEnglishDark: Story = {
  ...dashboard(768),
  globals: { locale: "en", theme: "dark" },
};

export const InvalidGraphIsRejected: Story = {
  args: {
    width: 560,
    messages: surface(
      { component: "Graph", graph: { "@path": "/graph" }, label: "Broken" },
      { graph: { nodes: [{ id: "a", label: "A" }], edges: [{ from: "a", to: "missing" }] } },
    ),
  },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector("[data-slot=graph-diagram]")).toBeNull();
    await expect(canvasElement.querySelector("[aria-busy='true']")).not.toBeNull();
  },
};
