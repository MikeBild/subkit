import { z } from "zod";
import { ResultPayloadSchema } from "../catalog/result.ts";
import {
  ChartDataSchema,
  EffectChipSchema,
  FactSchema,
  FlowStepSchema,
  TableDataSchema,
} from "../catalog/values.ts";
import { VaultItemViewSchema } from "../catalog/vault.ts";
import { DashboardDataSchema } from "../catalog/viz.ts";

export const CARD_STATES = ["open", "fulfilled", "superseded", "expired", "cancelled"] as const;
export const CardStateSchema = z.enum(CARD_STATES);
export type CardState = z.infer<typeof CardStateSchema>;

export const CardRefSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,12}$/)
  .meta({ description: "Short handle for channel callbacks (Telegram allows 64 bytes)." });

const OptionValueSchema = z.string().regex(/^[a-z0-9_-]{1,16}$/);
const OptionSchema = z.strictObject({
  value: OptionValueSchema,
  label: z.string().min(1).max(60),
  description: z.string().max(120).optional(),
});

const base = {
  id: z.string().min(1),
  ref: CardRefSchema,
  title: z.string().min(1).max(80),
  body: z.string().max(600).optional(),
  state: CardStateSchema,
  supersededBy: z.string().optional(),
  link: z.url().optional().meta({ description: "Deep link into Cockpit for channels." }),
};

export const ChoiceCardSchema = z
  .strictObject({
    ...base,
    kind: z.literal("choice"),
    options: z.array(OptionSchema).min(2).max(8),
    escape: z.enum(["not_now", "rephrase"]),
  })
  .meta({ description: "Pick exactly one option. Typed yes never confirms a choice." });

export const MultiCardSchema = z
  .strictObject({
    ...base,
    kind: z.literal("multi"),
    options: z.array(OptionSchema).min(2).max(12),
    selected: z.array(OptionValueSchema).optional(),
    min: z.number().int().min(0).optional(),
    max: z.number().int().min(1).optional(),
  })
  .meta({ description: "Pick several options, then submit." });

export const FormFieldSchema = z.strictObject({
  id: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,31}$/),
  label: z.string().min(1).max(60),
  kind: z.enum(["text", "longText", "email", "number", "date", "choice", "checkbox"]),
  required: z.boolean().optional(),
  pattern: z.string().max(256).optional(),
  patternMessage: z.string().max(120).optional(),
  minLength: z.number().int().min(0).optional(),
  maxLength: z.number().int().min(1).optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  options: z.array(OptionSchema).optional(),
  placeholder: z.string().max(80).optional(),
});
export type FormField = z.infer<typeof FormFieldSchema>;

export const FormCardSchema = z
  .strictObject({
    ...base,
    kind: z.literal("form"),
    fields: z.array(FormFieldSchema).min(1).max(12),
    values: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
  })
  .meta({ description: "Inputs bound to /inputs/<id>; values survive remounts." });

export const FINAL_RUN_CHOICES = ["run", "turn_on", "save"] as const;
export type FinalRunChoice = (typeof FINAL_RUN_CHOICES)[number];
export const FINAL_RUN_PHASES = [
  "preparing",
  "ready",
  "acting",
  "done",
  "changed",
  "error",
] as const;
export type FinalRunPhase = (typeof FINAL_RUN_PHASES)[number];
export const FINAL_RUN_OUTCOMES = ["saved", "pair", "on", "running", "run_blocked"] as const;
export type FinalRunOutcome = (typeof FINAL_RUN_OUTCOMES)[number];

export const FinalRunCardSchema = z
  .strictObject({
    ...base,
    kind: z.literal("final-run"),
    summary: z.string().min(1).max(300),
    effects: z.array(EffectChipSchema).max(12),
    steps: z.array(FlowStepSchema).max(20).optional(),
    phase: z.enum(FINAL_RUN_PHASES),
    canRun: z.boolean(),
    canTurnOn: z.boolean(),
    outcome: z.enum(FINAL_RUN_OUTCOMES).optional(),
  })
  .meta({
    description:
      "The one confirmation per creation, at the final run: run now (or turn on when no run is possible), only save, or not now. Covers saving, turning on, the schedule and the first run.",
  });

export function finalRunMain(card: { canRun: boolean; canTurnOn: boolean }): "run" | "turn_on" {
  return !card.canRun && card.canTurnOn ? "turn_on" : "run";
}

export function finalRunActs(phase: FinalRunPhase): boolean {
  return phase === "ready" || phase === "changed";
}

export const PreviewCardSchema = z
  .strictObject({
    ...base,
    kind: z.literal("preview"),
    steps: z.array(FlowStepSchema).max(20),
    sample: TableDataSchema.optional(),
    verdict: z.strictObject({ ok: z.boolean(), text: z.string().max(200) }).optional(),
  })
  .meta({ description: "Dry run against the current goal; fills in progressively." });

export const ResultCardSchema = z
  .strictObject({
    ...base,
    kind: z.literal("result"),
    outcome: z.enum(["success", "partial", "failure"]),
    summary: z.string().min(1).max(300),
    facts: z.array(FactSchema).max(10).optional(),
    table: TableDataSchema.optional(),
    chart: ChartDataSchema.optional(),
    report: DashboardDataSchema.optional(),
    result: ResultPayloadSchema.optional(),
    vault: VaultItemViewSchema.optional(),
  })
  .meta({
    description:
      "What happened, with facts and an optional table, chart, report (Dashboard), full result (ResultView) or a masked vault entry (VaultItemView).",
  });

export const StatusCardSchema = z
  .strictObject({
    ...base,
    kind: z.literal("status"),
    phase: z.enum(["running", "done", "failed"]),
    steps: z.array(FlowStepSchema).max(20),
  })
  .meta({ description: "Live progress; steps update in place via /steps/<i>/status." });

export const ExplainCardSchema = z
  .strictObject({
    ...base,
    kind: z.literal("explain"),
    markdown: z.string().min(1).max(2000),
    facts: z.array(FactSchema).max(10).optional(),
  })
  .meta({ description: "A short explanation with key facts; no decision needed." });

export const SecretOnceCardSchema = z
  .strictObject({
    ...base,
    kind: z.literal("secret-once"),
    label: z.string().min(1).max(60),
    secret: z.string().min(1).meta({ description: "Web only. Never sent to channels." }),
  })
  .meta({ description: "Show a secret exactly once, then forget it." });

export const SUPPORT_DELIVERY = [
  "draft",
  "queued",
  "sent",
  "inProgress",
  "answered",
  "failed",
] as const;
export const SupportCardSchema = z
  .strictObject({
    ...base,
    kind: z.literal("support"),
    problem: z.string().min(1).max(300),
    context: z.array(FactSchema).max(10),
    diagnostics: z.string().max(2000).meta({ description: "Already redacted." }),
    attachments: z.number().int().min(0).max(3),
    screenshot: z.boolean(),
    delivery: z.enum(SUPPORT_DELIVERY),
  })
  .meta({ description: "A prefilled support request: send, edit or not now." });

export const CardSchema = z.discriminatedUnion("kind", [
  ChoiceCardSchema,
  MultiCardSchema,
  FormCardSchema,
  FinalRunCardSchema,
  PreviewCardSchema,
  ResultCardSchema,
  StatusCardSchema,
  ExplainCardSchema,
  SecretOnceCardSchema,
  SupportCardSchema,
]);
export type Card = z.infer<typeof CardSchema>;
export type CardKind = Card["kind"];
export type CardOf<K extends CardKind> = Extract<Card, { kind: K }>;

export const CARD_KINDS = CardSchema.options.map((option) => option.shape.kind.value);

export const CARD_ACTIONS = {
  choice: ["choose", "not_now", "rephrase"],
  multi: ["submit", "not_now"],
  form: ["submit", "not_now"],
  "final-run": ["run", "turn_on", "save", "not_now"],
  preview: ["looks_good", "rephrase"],
  result: ["report"],
  status: ["stop"],
  explain: ["ok"],
  "secret-once": ["ack"],
  support: ["send", "edit", "not_now"],
} as const satisfies Record<CardKind, readonly string[]>;

export type CardAction<K extends CardKind = CardKind> = (typeof CARD_ACTIONS)[K][number];
export type AnyCardAction = (typeof CARD_ACTIONS)[CardKind][number];

export function assertNever(value: never): never {
  throw new Error(`unexpected ${JSON.stringify(value)}`);
}
