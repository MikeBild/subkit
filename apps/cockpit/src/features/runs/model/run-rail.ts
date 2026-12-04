import { fromExecution, isBusyState, type StatusState } from "@ui/lib/status-vocabulary";
import type { StepState } from "@ui/organisms/step-graph";

export interface RunRailStep {
  label: string;
  state: StepState;
}

export interface RunRail {
  state: StatusState;
  steps: RunRailStep[];
  current: { number: number; total: number; name: string } | null;
}

export function runIsLive(status: string): boolean {
  if (status === "uncertain") return false;
  const state = fromExecution(status);
  return state !== null && isBusyState(state);
}

function stepState(status: string, runState: StatusState): StepState {
  const state = fromExecution(status);
  if (state === "done") return "done";
  if (state === "failed") return "failed";
  if (state === "you") return "waiting";
  if (state === "service") return runState === "you" ? "waiting" : "active";
  if (state === "running" || state === "preparing") return "active";
  if (state === "stopped") return "pending";
  return "done";
}

export function runRail(input: {
  status: string;
  steps: readonly { status: string; held?: boolean }[];
  planned: number | null | undefined;
  nameOf: (index: number) => string;
}): RunRail {
  const state = fromExecution(input.status) ?? "done";
  const executed = input.steps.map((step, index) => ({
    label: input.nameOf(index),
    state: step.held ? ("waiting" as const) : stepState(step.status, state),
  }));
  const planned = typeof input.planned === "number" ? input.planned : 0;
  const live = runIsLive(input.status);
  const rest = state === "done" ? 0 : Math.max(0, planned - executed.length);
  const steps: RunRailStep[] = [
    ...executed,
    ...Array.from({ length: rest }, (_, offset) => ({
      label: input.nameOf(executed.length + offset),
      state: "pending" as const,
    })),
  ];
  if (live && steps.length > 0 && !steps.some((step) => step.state !== "done")) {
    const last = steps[steps.length - 1];
    if (last) last.state = state === "you" ? "waiting" : "active";
  }
  const at = steps.findIndex(
    (step) => step.state === "active" || step.state === "waiting" || step.state === "failed",
  );
  const current =
    at >= 0 ? { number: at + 1, total: steps.length, name: steps[at]?.label ?? "" } : null;
  return { state, steps, current };
}
