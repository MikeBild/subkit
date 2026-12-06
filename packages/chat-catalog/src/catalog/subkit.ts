import { z } from "zod";
import {
  DataBindingSchema,
  DynamicBooleanSchema,
  DynamicStringSchema,
  EventActionSchema,
} from "../protocol/schema.ts";
import { BASIC_CATALOG, BASIC_COMPONENTS } from "./basic.ts";
import { type CatalogDefinition, defineComponent } from "./define.ts";
import { ResultPayloadSchema } from "./result.ts";
import {
  AuditEntrySchema,
  ChartDataSchema,
  DiffChipSchema,
  EffectChipSchema,
  FlowStepSchema,
  RunDaySchema,
  TableDataSchema,
} from "./values.ts";
import { VaultItemViewSchema } from "./vault.ts";
import {
  DashboardDataSchema,
  EntityKindSchema,
  GraphDataSchema,
  MeterListSchema,
  MeterSchema,
  RoleSchema,
  SparklineSchema,
  StatListSchema,
  StatSchema,
  StatusSchema,
  TimelineDataSchema,
} from "./viz.ts";

export const SUBKIT_CATALOG_ID = "subkit.dev/catalog/v1";

const bound = <T extends z.ZodType>(schema: T) => z.union([DataBindingSchema, schema]);

export const FlowDiagram = defineComponent(
  "FlowDiagram",
  "Trigger, steps and target as an icon chain with role colours, effect and live status per step. Bind steps to /steps so status and ms update in place.",
  { steps: bound(z.array(FlowStepSchema)), label: DynamicStringSchema },
);
export const RunHistory = defineComponent(
  "RunHistory",
  "One bar per day (default 14 days) with ok and failed runs.",
  { days: bound(z.array(RunDaySchema)), label: DynamicStringSchema },
);
export const DataTable = defineComponent(
  "DataTable",
  "A compact table with a caption. Use for samples and dry-run output.",
  { table: bound(TableDataSchema) },
);
export const Chart = defineComponent(
  "Chart",
  "A chart with legend, locale-formatted axes and a table view: bar (grouped, stacked, horizontal), line, area, combo, pie, donut, scatter, histogram, calendar, heatmap or funnel. Channels get a native chart or a table.",
  { chart: bound(ChartDataSchema) },
);
export const StatTile = defineComponent(
  "StatTile",
  "One KPI: value with unit or format, change against the previous value (good when up or down), optional target and sparkline.",
  { stat: bound(StatSchema) },
);
export const StatRow = defineComponent(
  "StatRow",
  "Up to 6 KPI tiles in a row that wraps on small screens.",
  { stats: bound(StatListSchema), label: DynamicStringSchema.optional() },
);
export const Meter = defineComponent(
  "Meter",
  "One value against a limit (quota or progress) with thresholds; never a gauge or a two-part pie.",
  { meter: bound(MeterSchema) },
);
export const MeterList = defineComponent(
  "MeterList",
  "Several named values, each against its own limit, as aligned bars.",
  { meters: bound(MeterListSchema), label: DynamicStringSchema.optional() },
);
export const Sparkline = defineComponent(
  "Sparkline",
  "A word-sized trend line without axes; the last point is marked.",
  { sparkline: bound(SparklineSchema) },
);
export const KindIcon = defineComponent(
  "KindIcon",
  "A SubKit icon for a system, step or app area in its role colour. Give label when the icon stands alone.",
  {
    kind: z.union([EntityKindSchema, DataBindingSchema]),
    label: DynamicStringSchema.optional(),
    shape: z.enum(["square", "circle"]).optional(),
  },
);
export const RoleIcon = defineComponent(
  "RoleIcon",
  "The icon and colour of a step role: trigger, read, compute, write or agent.",
  { role: z.union([RoleSchema, DataBindingSchema]), label: DynamicStringSchema.optional() },
);
export const StatusBadge = defineComponent(
  "StatusBadge",
  "A status from the one vocabulary (preparing, running, you, service, done, failed, stopped) as icon and word. One status per region.",
  { status: z.union([StatusSchema, DataBindingSchema]), detail: DynamicStringSchema.optional() },
);
export const Graph = defineComponent(
  "Graph",
  "Nodes and edges laid out in layers that fit the width: dependencies, structures, state machines (cycles allowed). Up to 40 nodes and 80 edges. Use FlowDiagram for a linear workflow.",
  { graph: bound(GraphDataSchema), label: DynamicStringSchema },
);
export const Timeline = defineComponent(
  "Timeline",
  "Events over time, or spans in lanes like a Gantt chart for runs and schedules, with optional event markers.",
  { timeline: bound(TimelineDataSchema), label: DynamicStringSchema },
);
export const Dashboard = defineComponent(
  "Dashboard",
  "A small report in a responsive grid of up to 12 tiles: stats, meters, sparklines, charts, tables, graphs, timelines, flows and short text.",
  { dashboard: bound(DashboardDataSchema) },
);
export const EffectChips = defineComponent(
  "EffectChips",
  "What a step or workflow reads, writes, sends, deletes or spends.",
  { effects: bound(z.array(EffectChipSchema)) },
);
export const DiffChips = defineComponent(
  "DiffChips",
  "Added, removed and changed items between two versions.",
  { changes: bound(z.array(DiffChipSchema)) },
);
export const AuditTimeline = defineComponent(
  "AuditTimeline",
  "Audit entries grouped by day, newest first.",
  { entries: bound(z.array(AuditEntrySchema)) },
);
export const SecretOnce = defineComponent(
  "SecretOnce",
  "Shows a secret exactly once, masked until revealed. Web only; channels get a link.",
  {
    label: DynamicStringSchema,
    value: DataBindingSchema,
    acknowledge: EventActionSchema,
  },
);
export const ApprovalBar = defineComponent(
  "ApprovalBar",
  "The single write gate: save, save and enable, or describe differently. Never in a Modal.",
  {
    save: EventActionSchema,
    saveAndEnable: EventActionSchema.optional(),
    rephrase: EventActionSchema,
    busy: DynamicBooleanSchema.optional(),
  },
);
export const McpApp = defineComponent(
  "McpApp",
  "An MCP app in a sandboxed iframe. Web only; channels get a link.",
  {
    url: DynamicStringSchema,
    title: DynamicStringSchema,
    height: z.number().int().min(120).max(1200).optional(),
  },
);

export const ResultView = defineComponent(
  "ResultView",
  "A workflow or agent result in its own format: JSON as tree, table or chart, CSV and XLSX as tables, XML as tree, HTML sandboxed, Markdown, PDF, images, audio, video or a file to download. Always has a raw view. Bind result to a path the engine fills; never inline large data or write HTML yourself.",
  { result: bound(ResultPayloadSchema), label: DynamicStringSchema.optional() },
);
export const VaultItemView = defineComponent(
  "VaultItemView",
  "A vault entry (card, bank account, API key, login, OAuth connection, certificate, note) with public metadata only. Values stay masked; only the person can reveal them in the app. Never put a secret value here.",
  { item: bound(VaultItemViewSchema) },
);

export const SUBKIT_COMPONENTS = [
  FlowDiagram,
  RunHistory,
  DataTable,
  Chart,
  EffectChips,
  DiffChips,
  AuditTimeline,
  SecretOnce,
  ApprovalBar,
  McpApp,
  ResultView,
  VaultItemView,
  StatTile,
  StatRow,
  Meter,
  MeterList,
  Sparkline,
  KindIcon,
  RoleIcon,
  StatusBadge,
  Graph,
  Timeline,
  Dashboard,
] as const;
export type SubkitComponentName = (typeof SUBKIT_COMPONENTS)[number]["name"];

export const SUBKIT_CATALOG: CatalogDefinition = {
  catalogId: SUBKIT_CATALOG_ID,
  title: "SubKit catalog v1",
  components: [...BASIC_COMPONENTS, ...SUBKIT_COMPONENTS],
  functions: BASIC_CATALOG.functions,
};
