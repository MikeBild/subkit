import type { Task, TaskRun } from "../../tasks/index.ts";
import { taskCockpitPath } from "./task-tool-contract.ts";

type PausedTask = Pick<Task, "id" | "name" | "paused_at">;
type OpenRun = Pick<TaskRun, "id" | "state">;

export interface TaskPauseAnswer {
  readonly task_id: string;
  readonly name: string;
  readonly paused: boolean;
  readonly changed: boolean;
  readonly run?: { readonly task_run_id: string; readonly state: TaskRun["state"] };
  readonly message: string;
  readonly cockpit_path: string;
}

function answer(task: PausedTask, changed: boolean, message: string): TaskPauseAnswer {
  return {
    task_id: task.id,
    name: task.name,
    paused: task.paused_at !== null,
    changed,
    message,
    cockpit_path: taskCockpitPath(task.id),
  };
}

export function pauseAnswer(task: PausedTask, was_paused: boolean): TaskPauseAnswer {
  return was_paused
    ? answer(task, false, "This task was already paused. Nothing changed.")
    : answer(
        task,
        true,
        "The task is paused. No run starts, and a running run sleeps until resume_task. The standing permission stays as it is.",
      );
}

function openRunSentence(run: OpenRun | null): string {
  if (!run) return "It has no open run.";
  return run.state === "running"
    ? "Its open run continues."
    : `The state of its run is ${run.state}.`;
}

export function resumeAnswer(
  task: PausedTask,
  was_paused: boolean,
  run: OpenRun | null,
): TaskPauseAnswer {
  const base = was_paused
    ? answer(task, true, `The task is active again. ${openRunSentence(run)}`)
    : answer(task, false, "This task was not paused. Nothing changed.");
  return run ? { ...base, run: { task_run_id: run.id, state: run.state } } : base;
}
