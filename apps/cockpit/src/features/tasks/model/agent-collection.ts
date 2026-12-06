import type { CollectionConfig } from "@ui/lib/collection";
import type { FlowStep } from "@ui/lib/flow-vocabulary";
import { RUN_DAYS, type RunOutcome } from "@ui/lib/run-history";
import { cronWords, dayIndex, humanizeCategory } from "@/features/workflows";
import type { Translate, TranslationKey } from "@/lib/i18n";
import { type TaskRun, type TaskStatusKind, type TaskView, taskStatus } from "./tasks-model";

export const AGENT_STATES = ["needs", "running", "paused"] as const;
export type AgentState = (typeof AGENT_STATES)[number];

export const AGENT_STATE_KEYS = {
  needs: "col.filter.needs",
  running: "agc.state.running",
  paused: "agc.state.paused",
} as const satisfies Record<AgentState, TranslationKey>;

const NEEDS_KINDS: ReadonlySet<TaskStatusKind> = new Set([
  "failed",
  "grant_required",
  "waiting",
  "result_ready",
]);

export function agentStatus(task: TaskView) {
  return taskStatus({ task, run: task.latest_run, grantLive: task.grant_live });
}

export function agentState(task: TaskView): AgentState {
  const kind = agentStatus(task).kind;
  if (kind === "paused") return "paused";
  return NEEDS_KINDS.has(kind) ? "needs" : "running";
}

export function agentStateLabel(task: TaskView): TranslationKey {
  const kind = agentStatus(task).kind;
  if (kind === "paused") return "agc.state.paused";
  if (kind === "failed") return "agc.state.failed";
  if (kind === "grant_required") return "agc.state.waiting";
  if (NEEDS_KINDS.has(kind)) return "col.filter.needs";
  return "agc.state.running";
}

export function agentReason(task: TaskView): TranslationKey {
  const status = agentStatus(task);
  if (status.kind === "grant_required") return "agc.reason.grant";
  if (status.kind === "failed") return "agc.reason.failed";
  return status.line;
}

export function agentTrigger(
  task: Pick<TaskView, "schedule_cron" | "schedule_run_at">,
  t: Translate,
  localeTag: string,
): string {
  if (task.schedule_cron) return cronWords(task.schedule_cron, t, localeTag);
  if (task.schedule_run_at) return t("agc.onEvent");
  return t("agc.manual");
}

export function agentUses(
  task: Pick<TaskView, "bindings">,
  names: {
    workflows: ReadonlyMap<string, string>;
    web: string;
    skills?: ReadonlyMap<string, string> | undefined;
  },
): string[] {
  const workflows = task.bindings.workflow_ids.map((id) => names.workflows.get(id) ?? id);
  const skills = task.bindings.skill_slugs.map((slug) => names.skills?.get(slug) ?? slug);
  return [...workflows, ...skills, ...(task.bindings.web_search ? [names.web] : [])];
}

export function agentChain(
  task: TaskView,
  input: { t: Translate; localeTag: string; uses: readonly string[] },
): FlowStep[] {
  const { t } = input;
  return [
    { label: agentTrigger(task, t, input.localeTag), role: "trigger" },
    {
      label: t("agc.agent"),
      detail: t("agc.goal", { goal: task.goal }),
      role: "agent",
      kind: "agent",
    },
    ...input.uses.map((label): FlowStep => ({ label, role: "read" })),
    { label: t("agc.inbox"), detail: t("agc.result"), role: "write", kind: "inbox" },
  ];
}

const RUN_FAILED: ReadonlySet<TaskRun["state"]> = new Set(["failed", "aborted"]);
const RUN_DONE: ReadonlySet<TaskRun["state"]> = new Set(["completed", "result_ready"]);

export function taskRunOutcome(state: TaskRun["state"]): Exclude<RunOutcome, "none"> | null {
  if (RUN_FAILED.has(state)) return "fail";
  if (RUN_DONE.has(state)) return "success";
  return null;
}

export function taskRunBars(
  runs: readonly Pick<TaskRun, "state" | "created_at">[],
  now: Date,
  days = RUN_DAYS,
): RunOutcome[] {
  const bars = Array.from({ length: days }, (): RunOutcome => "none");
  for (const run of runs) {
    const outcome = taskRunOutcome(run.state);
    const index = dayIndex(run.created_at, now, days);
    if (outcome === null || index === null) continue;
    if (outcome === "fail" || bars[index] !== "fail") bars[index] = outcome;
  }
  return bars;
}

export interface AgentRow {
  id: string;
  task: TaskView;
  title: string;
  category: string;
  state: AgentState;
  chain: FlowStep[];
  bars: RunOutcome[];
}

export function agentCollectionConfig(t: Translate): CollectionConfig<AgentRow> {
  return {
    id: (row) => row.id,
    text: (row) => `${row.title} ${row.category} ${row.task.goal}`,
    filters: [
      { id: "all", label: t("col.filter.all"), test: () => true, dot: "bg-foreground" },
      {
        id: "needs",
        label: t("col.filter.needs"),
        test: (row) => row.state === "needs",
        dot: "bg-destructive",
      },
      {
        id: "running",
        label: t("col.filter.running"),
        test: (row) => row.state === "running",
        dot: "bg-success",
      },
      {
        id: "paused",
        label: t("col.filter.paused"),
        test: (row) => row.state === "paused",
        dot: "bg-muted-foreground",
      },
    ],
    groupings: [
      { id: "category", label: t("col.group.category"), key: (row) => row.category },
      { id: "state", label: t("col.group.state"), key: (row) => t(AGENT_STATE_KEYS[row.state]) },
      { id: "none", label: t("col.group.none"), key: null },
    ],
    order: AGENT_STATES.map((state) => t(AGENT_STATE_KEYS[state])),
    limit: 6,
  };
}

export function agentCategory(task: Pick<TaskView, "category">, uncategorized: string): string {
  return humanizeCategory(task.category, uncategorized);
}
