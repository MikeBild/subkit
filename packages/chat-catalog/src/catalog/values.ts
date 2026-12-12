import { z } from "zod";

export const StepRoleSchema = z
  .enum(["trigger", "read", "ai", "write", "target"])
  .meta({ description: "Role colour: trigger orange, read neutral, ai indigo, target green." });
export const StepStatusSchema = z.enum(["pending", "running", "ok", "failed", "skipped"]);
export const EffectSchema = z.enum(["none", "reads", "writes"]);

export const FlowStepSchema = z.strictObject({
  id: z.string().min(1),
  label: z.string().min(1),
  role: StepRoleSchema,
  effect: EffectSchema.optional(),
  status: StepStatusSchema.optional(),
  ms: z.number().nonnegative().optional(),
});
export type FlowStep = z.infer<typeof FlowStepSchema>;

export const RunDaySchema = z.strictObject({
  date: z.iso.date(),
  ok: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
});
export type RunDay = z.infer<typeof RunDaySchema>;

export const CellSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);
export const TableColumnSchema = z.strictObject({
  key: z.string().min(1),
  label: z.string(),
  align: z.enum(["left", "center", "right"]).optional(),
});
export const TableDataSchema = z.strictObject({
  caption: z.string().optional(),
  columns: z.array(TableColumnSchema).min(1),
  rows: z.array(z.record(z.string(), CellSchema)),
});
export type TableData = z.infer<typeof TableDataSchema>;

export { type ChartData, ChartDataSchema } from "./chart.ts";

export const EffectChipSchema = z.strictObject({
  kind: z.enum(["read", "write", "send", "delete", "spend"]),
  label: z.string().min(1),
  target: z.string().optional(),
});
export type EffectChip = z.infer<typeof EffectChipSchema>;

export const DiffChipSchema = z.strictObject({
  change: z.enum(["added", "removed", "changed"]),
  label: z.string().min(1),
  before: z.string().optional(),
  after: z.string().optional(),
});
export type DiffChip = z.infer<typeof DiffChipSchema>;

export const AuditEntrySchema = z.strictObject({
  id: z.string().min(1),
  at: z.iso.datetime({ offset: true }),
  actor: z.string(),
  action: z.string(),
  summary: z.string(),
  tone: z.enum(["success", "warning", "danger", "info", "neutral"]).optional(),
});
export type AuditEntry = z.infer<typeof AuditEntrySchema>;

export const FactSchema = z.strictObject({ label: z.string().min(1), value: z.string() });
export type Fact = z.infer<typeof FactSchema>;
