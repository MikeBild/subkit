import type { TranslationKey } from "@/lib/i18n";
import type { TaskRunGlance } from "./task-needs-you";

export interface SourceTask {
  readonly id: string;
  readonly name: string;
  readonly source_message_id: string | null;
  readonly latest_run?: TaskRunGlance | null;
  readonly next_start_at?: string | null;
}

export type MessageTask = Omit<SourceTask, "source_message_id">;

export interface TaskChipState {
  readonly label: TranslationKey;
  readonly tone: "info" | "warning" | "success" | "danger" | "neutral";
}

const CHIP_STATES: Readonly<Record<string, TaskChipState>> = {
  running: { label: "chat.sourceTask.running", tone: "info" },
  sleeping: { label: "chat.sourceTask.running", tone: "info" },
  waiting: { label: "chat.sourceTask.needsYou", tone: "warning" },
  result_ready: { label: "chat.sourceTask.resultReady", tone: "success" },
  completed: { label: "chat.sourceTask.done", tone: "neutral" },
  failed: { label: "chat.sourceTask.failed", tone: "danger" },
};

export function taskChipState(run: TaskRunGlance | null | undefined): TaskChipState | null {
  return run && Object.hasOwn(CHIP_STATES, run.state) ? (CHIP_STATES[run.state] ?? null) : null;
}

export function tasksBySourceMessage(
  tasks: readonly SourceTask[],
): ReadonlyMap<string, readonly MessageTask[]> {
  const grouped = new Map<string, MessageTask[]>();
  for (const task of tasks) {
    if (!task.source_message_id) continue;
    const list = grouped.get(task.source_message_id) ?? [];
    const { source_message_id: _, ...shown } = task;
    list.push(shown);
    grouped.set(task.source_message_id, list);
  }
  return grouped;
}

export function messageIdFromHash(hash: string): string | null {
  const match = /^#message-([0-9a-f-]{36})$/i.exec(decodeURIComponent(hash));
  return match?.[1] ?? null;
}
