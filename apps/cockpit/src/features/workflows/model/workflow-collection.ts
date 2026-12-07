import type { components } from "@cli-core/engine-api/openapi";
import type { CollectionConfig } from "@ui/lib/collection";
import type { FlowStep, StepRole } from "@ui/lib/flow-vocabulary";
import { RUN_DAYS, type RunOutcome } from "@ui/lib/run-history";
import type { Translate, TranslationKey } from "@/lib/i18n";
import { cronWords } from "./cron-words";
import { humanizeCategory } from "./workflow-category";
import { READ_VERBS, readStepDefinition, type WorkflowStepDefinition } from "./workflow-steps";

export type WorkflowListItem = components["schemas"]["WorkflowListItem"];
export type WorkflowRecord = components["schemas"]["Workflow"];
type OperatingStatus = NonNullable<WorkflowListItem["operating_status"]>;
type StatsResponse = components["schemas"]["StatsExecutionsResponse"];

export const WORKFLOW_STATES = ["needs", "on", "off"] as const;
export type WorkflowState = (typeof WORKFLOW_STATES)[number];

export const WORKFLOW_STATE_KEYS = {
  needs: "wfc.state.needs",
  on: "wfc.state.on",
  off: "wfc.state.off",
} as const satisfies Record<WorkflowState, TranslationKey>;

const NEEDS_REASON = {
  failing: "wfc.reason.failing",
  repair_required: "wfc.reason.repair",
  stopped: "wfc.reason.stopped",
  waiting_approval: "wfc.reason.approval",
  waiting_connector: "wfc.reason.connector",
} as const satisfies Partial<Record<OperatingStatus, TranslationKey>>;

type NeedsStatus = keyof typeof NEEDS_REASON;

function needsStatus(status: OperatingStatus | undefined): status is NeedsStatus {
  return status !== undefined && Object.hasOwn(NEEDS_REASON, status);
}

export function workflowState(item: WorkflowListItem): WorkflowState {
  if (needsStatus(item.operating_status)) return "needs";
  if (item.operating_status === "disabled" || item.operating_status === "unapproved") return "off";
  const trigger = item.effective_trigger;
  if (trigger.kind === "request") return "off";
  if (trigger.state === "paused" || trigger.state === "declared_unbound") return "off";
  return "on";
}

export function needsReason(item: WorkflowListItem): TranslationKey | null {
  return needsStatus(item.operating_status) ? NEEDS_REASON[item.operating_status] : null;
}

export function triggerLabel(
  item: Pick<WorkflowRecord, "schedule" | "effective_trigger">,
  t: Translate,
  localeTag: string,
): string {
  if (item.schedule) return cronWords(item.schedule.cron, t, localeTag);
  switch (item.effective_trigger.kind) {
    case "schedule":
      return t("wfc.trigger.request");
    case "webhook":
      return t("wfc.trigger.webhook");
    case "request":
      return t("wfc.trigger.request");
  }
}

export function stepRole(definition: WorkflowStepDefinition): StepRole {
  const { essence } = definition;
  if (essence.kind !== "request") return "compute";
  return READ_VERBS.has((essence.verb ?? "GET").toUpperCase()) ? "read" : "write";
}

function stepLabel(
  definition: WorkflowStepDefinition,
  names: ReadonlyMap<string, string>,
  aiLabel: string,
): { label: string; detail: string | undefined } {
  const service =
    definition.connector ?? (definition.connectorId ? names.get(definition.connectorId) : null);
  const target =
    definition.essence.kind === "request" ? (definition.essence.target ?? undefined) : undefined;
  if (service) return { label: service, detail: target };
  if (definition.essence.kind === "model") return { label: aiLabel, detail: undefined };
  return { label: definition.kind || definition.id, detail: target };
}

export function workflowChain(
  item: Pick<WorkflowListItem, "steps" | "connector_references">,
  trigger: string,
  aiLabel: string,
): FlowStep[] {
  const names = new Map(
    item.connector_references.flatMap((entry) =>
      entry.connector_id && entry.name ? [[entry.connector_id, entry.name] as const] : [],
    ),
  );
  const steps = item.steps.map((raw, index) => {
    const definition = readStepDefinition(raw, index);
    const role = stepRole(definition);
    const named = stepLabel(definition, names, aiLabel);
    const step: FlowStep = {
      id: definition.id,
      label: named.label,
      detail: named.detail,
      role,
    };
    const ai: FlowStep = { ...step, kind: "ai" };
    return definition.essence.kind === "model" ? ai : step;
  });
  return [{ label: trigger, role: "trigger" }, ...steps];
}

export function dayIndex(iso: string, now: Date, days = RUN_DAYS): number | null {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const at = new Date(iso);
  const diff = Math.floor((start.getTime() - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000);
  if (diff < 0 || diff >= days) return null;
  return days - 1 - diff;
}

const FAILED = new Set(["failed", "timed_out", "cancelled", "error"]);
const SUCCEEDED = new Set(["completed", "succeeded", "success"]);

export interface WorkflowRunStats {
  bars: RunOutcome[];
  averageMs: number | null;
  runs: number;
}

export function runStatsByWorkflow(
  stats: Pick<StatsResponse, "groups"> | undefined,
  now: Date,
  days = RUN_DAYS,
): ReadonlyMap<string, WorkflowRunStats> {
  const byWorkflow = new Map<
    string,
    { bars: RunOutcome[]; total: number; weighted: number; runs: number }
  >();
  for (const group of stats?.groups ?? []) {
    const id = group.key.workflow_id;
    const status = group.key.outcome ?? group.key.status ?? "";
    if (!id) continue;
    const entry = byWorkflow.get(id) ?? {
      bars: Array.from({ length: days }, (): RunOutcome => "none"),
      total: 0,
      weighted: 0,
      runs: 0,
    };
    for (const bucket of group.buckets) {
      if (bucket.executions === 0) continue;
      const index = dayIndex(bucket.ts, now, days);
      if (index === null) continue;
      const current = entry.bars[index];
      if (FAILED.has(status)) entry.bars[index] = "fail";
      else if (status === "held" && current !== "fail") entry.bars[index] = "held";
      else if (SUCCEEDED.has(status) && current === "none") entry.bars[index] = "success";
    }
    const count = group.totals.executions;
    entry.runs += count;
    const mean = group.totals.duration_ms.avg;
    if (typeof mean === "number" && count > 0) {
      entry.total += count;
      entry.weighted += mean * count;
    }
    byWorkflow.set(id, entry);
  }
  return new Map(
    [...byWorkflow].map(([id, entry]) => [
      id,
      {
        bars: entry.bars,
        runs: entry.runs,
        averageMs: entry.total > 0 ? Math.round(entry.weighted / entry.total) : null,
      },
    ]),
  );
}

export interface WorkflowRow {
  id: string;
  item: WorkflowListItem;
  title: string;
  category: string;
  state: WorkflowState;
  chain: FlowStep[];
  bars: RunOutcome[];
  fresh: boolean;
}

const NEW_FOR_MS = 86_400_000;

export function workflowRow(
  item: WorkflowListItem,
  input: { t: Translate; localeTag: string; stats: WorkflowRunStats | undefined; now: Date },
): WorkflowRow {
  return {
    id: item.id,
    item,
    title: item.name,
    category: humanizeCategory(item.category, input.t("catalog.categoryOther")),
    state: workflowState(item),
    chain: workflowChain(
      item,
      triggerLabel(item, input.t, input.localeTag),
      input.t("catalog.createdBy.ai"),
    ),
    bars: input.stats?.bars ?? [],
    fresh: input.now.getTime() - new Date(item.created_at).getTime() < NEW_FOR_MS,
  };
}

export function workflowCollectionConfig(t: Translate): CollectionConfig<WorkflowRow> {
  return {
    id: (row) => row.id,
    text: (row) => `${row.title} ${row.category} ${row.item.description ?? ""}`,
    filters: [
      { id: "all", label: t("col.filter.all"), test: () => true, dot: "bg-foreground" },
      {
        id: "needs",
        label: t("col.filter.needs"),
        test: (row) => row.state === "needs",
        dot: "bg-destructive",
      },
      { id: "on", label: t("col.filter.on"), test: (row) => row.state === "on", dot: "bg-success" },
      {
        id: "off",
        label: t("col.filter.off"),
        test: (row) => row.state === "off",
        dot: "bg-muted-foreground",
      },
    ],
    groupings: [
      { id: "category", label: t("col.group.category"), key: (row) => row.category },
      { id: "state", label: t("col.group.state"), key: (row) => t(WORKFLOW_STATE_KEYS[row.state]) },
      { id: "none", label: t("col.group.none"), key: null },
    ],
    top: [{ id: "new", label: t("col.top.new"), test: (row) => row.fresh }],
    order: WORKFLOW_STATES.map((state) => t(WORKFLOW_STATE_KEYS[state])),
    limit: 6,
  };
}
