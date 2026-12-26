import {
  classifyPersistedFailure,
  type PREVIEW_CLASSIFICATIONS,
} from "../execution/public/failure-class.ts";

export const OCCURRENCE_RUN_OUTCOMES = ["running", "succeeded", "failed", "aborted"] as const;
export type OccurrenceRunOutcome = (typeof OCCURRENCE_RUN_OUTCOMES)[number];

const EXECUTION_OUTCOME: Record<string, OccurrenceRunOutcome> = {
  queued: "running",
  running: "running",
  succeeded: "succeeded",
  failed: "failed",
  timed_out: "failed",
  aborted: "aborted",
};

const TASK_RUN_OUTCOME: Record<string, OccurrenceRunOutcome> = {
  running: "running",
  waiting: "running",
  sleeping: "running",
  result_ready: "succeeded",
  completed: "succeeded",
  failed: "failed",
  aborted: "aborted",
};

export interface OccurrenceRunRef {
  id: string;
  execution_id: string | null;
  task_run_id: string | null;
}

export interface RunStates {
  executions: ReadonlyMap<string, string>;
  task_runs: ReadonlyMap<string, string>;
}

export function occurrenceRunOutcome(
  occurrence: Omit<OccurrenceRunRef, "id">,
  states: RunStates,
): OccurrenceRunOutcome | null {
  if (occurrence.execution_id) {
    const status = states.executions.get(occurrence.execution_id);
    return status ? (EXECUTION_OUTCOME[status] ?? null) : null;
  }
  if (occurrence.task_run_id) {
    const state = states.task_runs.get(occurrence.task_run_id);
    return state ? (TASK_RUN_OUTCOME[state] ?? null) : null;
  }
  return null;
}

export function occurrenceRunOutcomes(
  occurrences: readonly OccurrenceRunRef[],
  states: RunStates,
): Map<string, OccurrenceRunOutcome | null> {
  return new Map(occurrences.map((o) => [o.id, occurrenceRunOutcome(o, states)]));
}

export interface ExecutionFailureRecord {
  readonly step_id: string | null;
  readonly error_code: string;
  readonly error_message: string;
  readonly error_class?: string | undefined;
}

export interface OccurrenceRunFailure {
  readonly cause_class: (typeof PREVIEW_CLASSIFICATIONS)[number];
  readonly step_id: string | null;
  readonly timed_out: boolean;
}

export function occurrenceRunFailure(
  status: string | undefined,
  failure: ExecutionFailureRecord | null | undefined,
): OccurrenceRunFailure | null {
  if (status !== "failed" && status !== "timed_out") return null;
  const classified = classifyPersistedFailure({
    status,
    error: failure
      ? {
          code: failure.error_code,
          message: failure.error_message,
          ...(failure.error_class ? { error_class: failure.error_class } : {}),
        }
      : null,
  });
  return {
    cause_class: status === "timed_out" ? "timeout" : classified.classification,
    step_id: failure?.step_id ?? null,
    timed_out: status === "timed_out",
  };
}
