import type { components } from "@cli-core/engine-api/openapi";
import type { RunOutcome } from "@ui/lib/run-history";
import { workflowSectionAnchor } from "@/app/links";
import { RUNS_FILTER_KEYS } from "@/features/runs";
import { formatDuration } from "./workflow-steps";

type ExecutionStep = components["schemas"]["ExecutionStep"];
type ExecutionListItem = components["schemas"]["ExecutionListItem"];

export const DETAIL_RUNS = 10;
export const AVERAGE_RUNS = 5;

const FAILED = new Set(["failed", "timed_out", "aborted", "cancelled"]);
const SUCCEEDED = new Set(["completed", "succeeded"]);

export function runOutcome(status: string): Exclude<RunOutcome, "none"> | null {
  if (FAILED.has(status)) return "fail";
  if (SUCCEEDED.has(status)) return "success";
  return null;
}

export function runDurationMs(run: Pick<ExecutionListItem, "started_at" | "finished_at">) {
  if (!run.started_at || !run.finished_at) return null;
  const ms = new Date(run.finished_at).getTime() - new Date(run.started_at).getTime();
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

export function averageMs(values: readonly (number | null)[]): number | null {
  const known = values.filter((value): value is number => value !== null);
  if (known.length === 0) return null;
  return Math.round(known.reduce((sum, value) => sum + value, 0) / known.length);
}

export function stepAverages(
  runs: readonly (readonly Pick<ExecutionStep, "step_key" | "duration_ms">[])[],
): ReadonlyMap<string, string> {
  const durations = new Map<string, (number | null)[]>();
  for (const steps of runs) {
    for (const step of steps) {
      durations.set(step.step_key, [...(durations.get(step.step_key) ?? []), step.duration_ms]);
    }
  }
  const out = new Map<string, string>();
  for (const [key, values] of durations) {
    const average = averageMs(values);
    if (average !== null) out.set(key, `Ø ${formatDuration(average)}`);
  }
  return out;
}

export function latestResultValue(input: {
  steps: readonly Pick<ExecutionStep, "output_preview" | "result_preview" | "status">[];
  markdown: string | null;
}): unknown {
  const last = [...input.steps].reverse().find((step) => step.status !== "skipped");
  if (last?.output_preview !== undefined && last.output_preview !== null)
    return last.output_preview;
  return input.markdown ?? last?.result_preview ?? null;
}

const FULL_PAGE_SECTIONS: ReadonlySet<string> = new Set(
  (["build", "approvals"] as const).map((section) => workflowSectionAnchor(section)),
);

const OVERLAY_PARAMS: ReadonlySet<string> = new Set(["runs", "review", ...RUNS_FILTER_KEYS]);

export function opensFullWorkflowPage(location: { search: string; hash: string }): boolean {
  const ownParams = [...new URLSearchParams(location.search).keys()].filter(
    (key) => !OVERLAY_PARAMS.has(key),
  );
  return ownParams.length > 0 || FULL_PAGE_SECTIONS.has(location.hash.replace(/^#/, ""));
}
