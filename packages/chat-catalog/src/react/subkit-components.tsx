import { Button as UiButton } from "@ui/atoms/button";
import { Pill, type Tone } from "@ui/atoms/pill";
import { Spinner } from "@ui/atoms/spinner";
import type { StepRole } from "@ui/lib/flow-vocabulary";
import { useI18n } from "@ui/lib/ui-context";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@ui/molecules/table";
import { FlowDiagram as UiFlowDiagram } from "@ui/organisms/flow-diagram";
import { Timeline } from "@ui/organisms/timeline";
import { VizChart } from "@ui/organisms/viz-chart";
import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import type { z } from "zod";
import {
  ApprovalBar,
  AuditTimeline,
  Chart,
  DataTable,
  DiffChips,
  EffectChips,
  FlowDiagram,
  McpApp,
  RunHistory,
  SecretOnce,
} from "../catalog/subkit.ts";
import {
  AuditEntrySchema,
  type ChartData,
  ChartDataSchema,
  DiffChipSchema,
  EffectChipSchema,
  type FlowStep,
  FlowStepSchema,
  RunDaySchema,
  type StepRoleSchema,
  type StepStatusSchema,
  type TableData,
  TableDataSchema,
} from "../catalog/values.ts";
import { toDisplayString } from "../protocol/functions.ts";
import { type Scope, useFlag, useLabels, useSurface, useText, useValue } from "./context.tsx";
import { entry, type RegistryEntry } from "./registry.tsx";

export function useData<S extends z.ZodType>(
  schema: S,
  value: unknown,
  scope: Scope,
): z.infer<S> | undefined {
  const resolved = useValue(value, scope);
  const parsed = schema.safeParse(resolved);
  return parsed.success ? parsed.data : undefined;
}

export function Pending({ label }: { label: string }) {
  return (
    <div
      aria-busy="true"
      className="flex items-center gap-2 rounded-md border border-dashed p-3 text-xs text-muted-foreground"
    >
      <Spinner aria-label={label} />
      {label}
    </div>
  );
}

const ROLE = {
  trigger: "trigger",
  read: "read",
  ai: "compute",
  write: "write",
  target: "write",
} as const satisfies Record<z.infer<typeof StepRoleSchema>, StepRole>;
const STEP_TONE = {
  pending: "neutral",
  running: "info",
  ok: "success",
  failed: "danger",
  skipped: "neutral",
} as const satisfies Record<z.infer<typeof StepStatusSchema>, Tone>;

export function FlowFigure({ steps, label }: { steps: readonly FlowStep[]; label: string }) {
  const labels = useLabels();
  const { lang } = useI18n();
  const ms = new Intl.NumberFormat(lang, { maximumFractionDigits: 0 });
  return (
    <figure className="flex min-w-0 flex-col gap-2">
      <figcaption className="text-xs font-medium text-muted-foreground">{label}</figcaption>
      <UiFlowDiagram
        label={label || labels.flow}
        density="compact"
        steps={steps.map((step) => ({
          id: step.id,
          label: step.label,
          role: ROLE[step.role],
          ...(step.status
            ? {
                status: {
                  tone: STEP_TONE[step.status],
                  label: labels.step[step.status],
                  pulse: step.status === "running",
                },
              }
            : {}),
          ...(step.ms === undefined ? {} : { stat: `${ms.format(step.ms)} ms` }),
        }))}
      />
    </figure>
  );
}

const FlowView = entry(FlowDiagram, ({ node, scope }) => {
  const labels = useLabels();
  const label = useText(node.label, scope);
  const steps = useData(FlowStepSchema.array(), node.steps, scope);
  if (!steps) return <Pending label={labels.loading} />;
  return <FlowFigure steps={steps} label={label} />;
});

const RunHistoryView = entry(RunHistory, ({ node, scope }) => {
  const labels = useLabels();
  const label = useText(node.label, scope);
  const days = useData(RunDaySchema.array(), node.days, scope);
  if (!days) return <Pending label={labels.loading} />;
  const max = Math.max(1, ...days.map((day) => day.ok + day.failed));
  return (
    <figure className="flex flex-col gap-1">
      <figcaption className="text-xs font-medium text-muted-foreground">{label}</figcaption>
      <ul className="flex h-10 items-end gap-0.5">
        {days.map((day) => (
          <li
            key={day.date}
            className="flex h-full flex-1 flex-col justify-end"
            title={labels.runDay(day.date, day.ok, day.failed)}
          >
            <span className="sr-only">{labels.runDay(day.date, day.ok, day.failed)}</span>
            <span
              className="rounded-t-sm bg-destructive"
              style={{ height: `${(day.failed / max) * 100}%` }}
            />
            <span className="bg-success" style={{ height: `${(day.ok / max) * 100}%` }} />
          </li>
        ))}
      </ul>
    </figure>
  );
});

export function DataTableFigure({ table }: { table: TableData }) {
  const labels = useLabels();
  const align = { left: "text-left", center: "text-center", right: "text-right" } as const;
  return (
    <Table>
      {table.caption ? <TableCaption>{table.caption}</TableCaption> : null}
      <TableHeader>
        <TableRow>
          {table.columns.map((column) => (
            <TableHead key={column.key} className={align[column.align ?? "left"]}>
              {column.label}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {table.rows.length === 0 ? (
          <TableRow>
            <TableCell colSpan={table.columns.length} className="text-muted-foreground">
              {labels.empty}
            </TableCell>
          </TableRow>
        ) : (
          table.rows.map((row, index) => (
            <TableRow key={String(index)}>
              {table.columns.map((column) => (
                <TableCell key={column.key} className={align[column.align ?? "left"]}>
                  {toDisplayString(row[column.key] ?? null)}
                </TableCell>
              ))}
            </TableRow>
          ))
        )}
      </TableBody>
    </Table>
  );
}

const DataTableView = entry(DataTable, ({ node, scope }) => {
  const labels = useLabels();
  const table = useData(TableDataSchema, node.table, scope);
  if (!table) return <Pending label={labels.loading} />;
  return <DataTableFigure table={table} />;
});

export function ChartFigure({ chart }: { chart: ChartData }) {
  return <VizChart spec={chart} />;
}

const ChartView = entry(Chart, ({ node, scope }) => {
  const chart = useData(ChartDataSchema, node.chart, scope);
  return <VizChart spec={chart ?? null} />;
});

const EFFECT_TONE = {
  read: "info",
  write: "warning",
  send: "info",
  delete: "danger",
  spend: "warning",
} as const;

const EffectChipsView = entry(EffectChips, ({ node, scope }) => {
  const labels = useLabels();
  const effects = useData(EffectChipSchema.array(), node.effects, scope);
  if (!effects) return <Pending label={labels.loading} />;
  return (
    <ul aria-label={labels.effects} className="flex flex-wrap gap-1.5">
      {effects.map((effect) => (
        <li key={`${effect.kind}-${effect.label}-${effect.target ?? ""}`}>
          <Pill tone={EFFECT_TONE[effect.kind]}>
            {labels.effect[effect.kind]} {effect.label}
            {effect.target ? ` · ${effect.target}` : ""}
          </Pill>
        </li>
      ))}
    </ul>
  );
});

const DIFF_TONE = { added: "success", removed: "danger", changed: "info" } as const;

const DiffChipsView = entry(DiffChips, ({ node, scope }) => {
  const labels = useLabels();
  const changes = useData(DiffChipSchema.array(), node.changes, scope);
  if (!changes) return <Pending label={labels.loading} />;
  return (
    <ul className="flex flex-wrap gap-1.5">
      {changes.map((change) => (
        <li key={`${change.change}-${change.label}`}>
          <Pill tone={DIFF_TONE[change.change]}>
            {labels.diff[change.change]}: {change.label}
            {change.before !== undefined || change.after !== undefined
              ? ` (${change.before ?? "–"} → ${change.after ?? "–"})`
              : ""}
          </Pill>
        </li>
      ))}
    </ul>
  );
});

const AuditTimelineView = entry(AuditTimeline, ({ node, scope }) => {
  const labels = useLabels();
  const { lang, fmt } = useI18n();
  const entries = useData(AuditEntrySchema.array(), node.entries, scope);
  if (!entries) return <Pending label={labels.loading} />;
  return (
    <Timeline
      lang={lang}
      time={fmt}
      items={[...entries]
        .sort((a, b) => b.at.localeCompare(a.at))
        .map((item) => ({
          id: item.id,
          at: item.at,
          tone: item.tone ?? "neutral",
          content: (
            <p className="text-sm">
              <span className="font-medium">{item.actor}</span> {item.action}: {item.summary}
            </p>
          ),
        }))}
    />
  );
});

const SecretOnceView = entry(SecretOnce, ({ node, scope }) => {
  const runtime = useSurface();
  const labels = useLabels();
  const [shown, setShown] = useState(false);
  const [copied, setCopied] = useState(false);
  const label = useText(node.label, scope);
  const secret = useText(node.value, scope);
  if (secret === "") return <Pending label={labels.loading} />;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-medium">{label}</p>
      <div className="flex items-center gap-2">
        <code
          className="flex-1 rounded-md border bg-muted px-2 py-1.5 font-mono text-sm"
          aria-live="polite"
        >
          {shown ? secret : "•".repeat(Math.min(secret.length, 24))}
        </code>
        <UiButton type="button" variant="outline" size="sm" onClick={() => setShown(!shown)}>
          {shown ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
          {shown ? labels.secret.hide : labels.secret.reveal}
        </UiButton>
        <UiButton
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            void navigator.clipboard?.writeText(secret).then(() => setCopied(true));
          }}
        >
          {copied ? labels.secret.copied : labels.secret.copy}
        </UiButton>
      </div>
      <p className="text-xs text-muted-foreground">{labels.secret.once}</p>
      <div>
        <UiButton
          type="button"
          disabled={runtime.closed}
          onClick={() => runtime.fire(node, scope, node.acknowledge)}
        >
          {labels.actions.ack}
        </UiButton>
      </div>
    </div>
  );
});

const ApprovalBarView = entry(ApprovalBar, ({ node, scope }) => {
  const runtime = useSurface();
  const labels = useLabels();
  const busy = useFlag(node.busy ?? false, scope);
  const disabled = runtime.closed || busy;
  return (
    <div className="flex flex-wrap items-center gap-2" aria-busy={busy}>
      {node.saveAndEnable ? (
        <UiButton
          type="button"
          disabled={disabled}
          onClick={() => runtime.fire(node, scope, node.saveAndEnable)}
        >
          {busy ? <Spinner aria-label={labels.loading} /> : null}
          {labels.actions.save_enable}
        </UiButton>
      ) : null}
      <UiButton
        type="button"
        variant={node.saveAndEnable ? "outline" : "default"}
        disabled={disabled}
        onClick={() => runtime.fire(node, scope, node.save)}
      >
        {labels.actions.save}
      </UiButton>
      <UiButton
        type="button"
        variant="ghost"
        disabled={disabled}
        onClick={() => runtime.fire(node, scope, node.rephrase)}
      >
        {labels.actions.rephrase}
      </UiButton>
    </div>
  );
});

const McpAppView = entry(McpApp, ({ node, scope }) => {
  const labels = useLabels();
  const url = useText(node.url, scope);
  const title = useText(node.title, scope);
  if (!url.startsWith("https://")) return <Pending label={labels.mcpApp} />;
  return (
    <iframe
      src={url}
      title={title || labels.mcpApp}
      sandbox="allow-scripts allow-forms"
      referrerPolicy="no-referrer"
      className="w-full rounded-md border"
      style={{ height: node.height ?? 360 }}
    />
  );
});

export const SUBKIT_REGISTRY: readonly RegistryEntry[] = [
  FlowView,
  RunHistoryView,
  DataTableView,
  ChartView,
  EffectChipsView,
  DiffChipsView,
  AuditTimelineView,
  SecretOnceView,
  ApprovalBarView,
  McpAppView,
];
