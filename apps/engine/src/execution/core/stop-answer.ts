import { type ExecutionStatus, isTerminalExecutionStatus } from "./status.ts";

export type StopOutcome =
  | "stopped"
  | "stopping"
  | "already_stopping"
  | "already_finished"
  | "finished_first";

export interface StopAnswer {
  readonly execution_id: string;
  readonly outcome: StopOutcome;
  readonly status: ExecutionStatus;
  readonly changed: boolean;
  readonly message: string;
}

const NOT_UNDONE = "Steps that already ran are not undone.";

export function stopOutcome(applied: boolean, status: ExecutionStatus): StopOutcome {
  const finished = isTerminalExecutionStatus(status);
  if (!applied) return finished ? "already_finished" : "already_stopping";
  if (!finished) return "stopping";
  return status === "aborted" ? "stopped" : "finished_first";
}

function sentence(outcome: StopOutcome, status: ExecutionStatus): string {
  switch (outcome) {
    case "stopped":
      return "The run is stopped.";
    case "stopping":
      return "The run is stopping; a step in progress may still finish. Read the final state with get_execution.";
    case "already_stopping":
      return "This run is already stopping. Nothing changed.";
    case "already_finished":
      return `This run had already finished (${status}). Nothing changed.`;
    case "finished_first":
      return `The run finished (${status}) before the stop took effect.`;
  }
}

export function stopAnswer(
  execution_id: string,
  applied: boolean,
  status: ExecutionStatus,
): StopAnswer {
  const outcome = stopOutcome(applied, status);
  return {
    execution_id,
    outcome,
    status,
    changed: applied && outcome !== "finished_first",
    message: `${sentence(outcome, status)} ${NOT_UNDONE}`,
  };
}
