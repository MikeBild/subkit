import { z } from "zod";
import { ChartDataSchema, valueFormatShape } from "./chart.ts";
import { FlowStepSchema, TableDataSchema } from "./values.ts";

export const ENTITY_KIND_NAMES = [
  "schedule",
  "event",
  "form",
  "github",
  "mail",
  "drive",
  "ai",
  "filter",
  "check",
  "inbox",
  "chart",
  "chat",
  "crm",
  "helpdesk",
  "calendar",
  "doc",
  "transform",
  "library",
  "web",
  "approval",
  "question",
  "error",
  "result",
  "collected",
  "agent",
  "image",
  "table",
  "key",
  "bell",
  "laptop",
  "phone",
  "package",
  "user",
  "plug",
  "lock",
  "coin",
  "code",
  "send",
  "brush",
  "process",
  "task",
  "vault",
  "audit",
  "settings",
  "shield",
] as const;
export const EntityKindSchema = z.enum(ENTITY_KIND_NAMES).meta({
  description:
    "SubKit icon for a thing: a source or target system (github, mail, drive, crm, chat, calendar, web …), a step (ai, filter, check, transform, approval), or an app area (process for a workflow, task, vault, audit, settings).",
});
export type CatalogEntityKind = z.infer<typeof EntityKindSchema>;

export const ROLE_NAMES = ["trigger", "read", "compute", "write", "agent"] as const;
export const RoleSchema = z.enum(ROLE_NAMES).meta({
  description:
    "Step role colour: trigger orange, read neutral, compute indigo, write green, agent violet.",
});

export const STATUS_NAMES = [
  "preparing",
  "running",
  "you",
  "service",
  "done",
  "failed",
  "stopped",
] as const;
export const StatusSchema = z.enum(STATUS_NAMES).meta({
  description:
    "The one status vocabulary: preparing, running, you (waiting for the person), service (waiting on a service), done, failed, stopped.",
});

export const StatSchema = z.strictObject({
  label: z.string().min(1).max(60),
  value: z.number().nullable(),
  ...valueFormatShape,
  previous: z.number().optional(),
  previousLabel: z.string().max(40).optional(),
  good: z.enum(["up", "down", "neutral"]).optional(),
  trend: z.array(z.number()).max(60).optional(),
  target: z.number().optional(),
});
export type Stat = z.infer<typeof StatSchema>;

export const StatListSchema = z.array(StatSchema).min(1).max(6);

export const MeterSchema = z
  .strictObject({
    label: z.string().min(1).max(60),
    value: z.number().nonnegative(),
    max: z.number().positive(),
    ...valueFormatShape,
    kind: z.enum(["quota", "progress"]).optional(),
    thresholds: z
      .strictObject({ warning: z.number().optional(), danger: z.number().optional() })
      .optional(),
  })
  .meta({
    description:
      "One value against a limit. quota (default) turns amber at 80 % and red at 100 % unless thresholds (absolute values) say otherwise; progress stays neutral.",
  });
export type MeterValue = z.infer<typeof MeterSchema>;

export const MeterListSchema = z.array(MeterSchema).min(1).max(12);

export const SparklineSchema = z.strictObject({
  label: z.string().min(1).max(60),
  values: z.array(z.number()).min(2).max(120),
  ...valueFormatShape,
});
export type SparklineData = z.infer<typeof SparklineSchema>;

export const GraphNodeSchema = z.strictObject({
  id: z.string().min(1).max(40),
  label: z.string().min(1).max(60),
  detail: z.string().max(80).optional(),
  kind: EntityKindSchema.optional(),
  role: RoleSchema.optional(),
  status: StatusSchema.optional(),
});

export const GraphEdgeSchema = z.strictObject({
  from: z.string().min(1),
  to: z.string().min(1),
  label: z.string().max(30).optional(),
});

export const GRAPH_LIMITS = { nodes: 40, edges: 80 } as const;

export const GraphDataSchema = z
  .strictObject({
    nodes: z.array(GraphNodeSchema).min(1).max(GRAPH_LIMITS.nodes),
    edges: z.array(GraphEdgeSchema).max(GRAPH_LIMITS.edges),
  })
  .refine((graph) => new Set(graph.nodes.map((node) => node.id)).size === graph.nodes.length, {
    message: "node ids must be unique",
  })
  .refine(
    (graph) => {
      const ids = new Set(graph.nodes.map((node) => node.id));
      return graph.edges.every((edge) => ids.has(edge.from) && ids.has(edge.to));
    },
    { message: "every edge must connect two existing node ids" },
  );
export type GraphData = z.infer<typeof GraphDataSchema>;

export const TimelineDataSchema = z
  .strictObject({
    events: z
      .array(
        z.strictObject({
          id: z.string().min(1),
          at: z.iso.datetime({ offset: true }),
          label: z.string().min(1).max(120),
          status: StatusSchema.optional(),
        }),
      )
      .max(100)
      .optional(),
    spans: z
      .array(
        z.strictObject({
          id: z.string().min(1),
          lane: z.string().min(1).max(60),
          label: z.string().min(1).max(60),
          start: z.iso.datetime({ offset: true }),
          end: z.iso.datetime({ offset: true }),
          status: StatusSchema.optional(),
        }),
      )
      .max(60)
      .optional(),
  })
  .refine((timeline) => (timeline.spans ?? []).every((span) => span.end >= span.start), {
    message: "a span must end after it starts",
  })
  .refine((timeline) => new Set((timeline.spans ?? []).map((span) => span.lane)).size <= 20, {
    message: "at most 20 lanes",
  });
export type TimelineData = z.infer<typeof TimelineDataSchema>;

export const VizBlockSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("stats"), stats: StatListSchema }),
  z.strictObject({ type: z.literal("meters"), meters: MeterListSchema }),
  z.strictObject({ type: z.literal("sparkline"), sparkline: SparklineSchema }),
  z.strictObject({ type: z.literal("chart"), chart: ChartDataSchema }),
  z.strictObject({ type: z.literal("table"), table: TableDataSchema }),
  z.strictObject({ type: z.literal("graph"), title: z.string().max(120), graph: GraphDataSchema }),
  z.strictObject({
    type: z.literal("timeline"),
    title: z.string().max(120),
    timeline: TimelineDataSchema,
  }),
  z.strictObject({
    type: z.literal("flow"),
    title: z.string().max(120),
    steps: z.array(FlowStepSchema).min(1).max(20),
  }),
  z.strictObject({ type: z.literal("text"), markdown: z.string().max(2000) }),
]);
export type VizBlock = z.infer<typeof VizBlockSchema>;
export type VizBlockType = VizBlock["type"];

export const DashboardTileSchema = z.strictObject({
  span: z.union([z.literal(1), z.literal(2), z.literal("full")]).optional(),
  block: VizBlockSchema,
});

export const DashboardDataSchema = z
  .strictObject({
    title: z.string().max(120).optional(),
    tiles: z.array(DashboardTileSchema).min(1).max(12),
  })
  .meta({
    description:
      "A small report: up to 12 tiles in a responsive grid (1 column on phones, 2 on tablets, 3 on wide screens). span 2 or full widens a tile.",
  });
export type DashboardData = z.infer<typeof DashboardDataSchema>;
