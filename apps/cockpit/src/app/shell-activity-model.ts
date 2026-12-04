import {
  fromExecution,
  fromTaskRun,
  isBusyState,
  isOpenState,
  type StatusState,
} from "@ui/lib/status-vocabulary";
import { runHref, taskHref } from "@/app/links";
import { waitingParty } from "@/features/tasks";

/** The statuses of a run that is still under way, as the top bar asks for them. */
export const ACTIVE_RUN_STATUSES = "queued,running,waiting_for_device,waiting_for_mcp_task";

/** The most entries the top-bar popover lists. */
export const SHELL_ACTIVITY_LIMIT = 5;

export interface ActiveRunLike {
  id: string;
  status: string;
  workflow_name?: string | null;
}

export interface ActiveTaskLike {
  id: string;
  name: string;
  latest_run?: { state: string; waiting_reason?: string | null } | null;
}

export interface ShellActivityItem {
  kind: "workflow" | "task";
  id: string;
  name: string | null;
  state: StatusState;
  href: string;
}

export interface ShellActivityView {
  running: number;
  waiting: number;
  items: readonly ShellActivityItem[];
  hidden: boolean;
}

export function runItems(runs: readonly ActiveRunLike[]): ShellActivityItem[] {
  return runs.flatMap((run) => {
    const state = fromExecution(run.status);
    if (!state || !isOpenState(state)) return [];
    return [
      {
        kind: "workflow" as const,
        id: run.id,
        name: run.workflow_name?.trim() || null,
        state,
        href: runHref(run.id),
      },
    ];
  });
}

export function taskItems(tasks: readonly ActiveTaskLike[]): ShellActivityItem[] {
  return tasks.flatMap((task) => {
    const run = task.latest_run;
    if (!run) return [];
    const state = fromTaskRun(run.state, waitingParty(run));
    if (!state || !isOpenState(state)) return [];
    return [
      {
        kind: "task" as const,
        id: task.id,
        name: task.name.trim() || null,
        state,
        href: taskHref(task.id),
      },
    ];
  });
}

const ORDER: Record<StatusState, number> = {
  you: 0,
  service: 1,
  running: 2,
  preparing: 3,
  done: 4,
  failed: 5,
  stopped: 6,
};

/**
 * What the top bar shows: how many things run, how many wait for you, and up to five
 * entries, those waiting for you first. The waiting count is the sidebar's attention
 * number when it is known, so both places show the same figure.
 */
export function shellActivity(input: {
  runs: readonly ActiveRunLike[];
  tasks: readonly ActiveTaskLike[];
  attentionBadge: number | null;
}): ShellActivityView {
  const all = [...runItems(input.runs), ...taskItems(input.tasks)];
  const running = all.filter((item) => isBusyState(item.state)).length;
  const waiting = input.attentionBadge ?? all.filter((item) => item.state === "you").length;
  const items = all
    .map((item, index) => ({ item, index }))
    .sort((a, b) => ORDER[a.item.state] - ORDER[b.item.state] || a.index - b.index)
    .slice(0, SHELL_ACTIVITY_LIMIT)
    .map(({ item }) => item);
  return { running, waiting, items, hidden: running === 0 && waiting === 0 };
}
