export const RUN_OUTCOMES = ["success", "fail", "held", "none"] as const;
export type RunOutcome = (typeof RUN_OUTCOMES)[number];

export const FAILED_RUN_STATUSES = ["failed", "timed_out", "aborted"] as const;
export const FINISHED_RUN_STATUSES = ["succeeded", ...FAILED_RUN_STATUSES] as const;
const FAILED: ReadonlySet<string> = new Set(FAILED_RUN_STATUSES);

export interface RunRecord {
  status: string;
  held_effects?: boolean | null | undefined;
  hold_writes?: boolean | null | undefined;
  outcome?: { kind?: string } | null | undefined;
}

export interface RunCounts {
  success: number;
  fail: number;
}

export interface RunSummary {
  days: number;
  success: number;
  fail: number;
  held: number;
  none: number;
  rate: number | null;
}

export const RUN_DAYS = 14;

export function runWasHeld(run: RunRecord): boolean {
  return run.outcome?.kind === "held" || run.held_effects === true;
}

export function runWasTrial(run: Pick<RunRecord, "hold_writes">): boolean {
  return run.hold_writes === true;
}

export function runOutcomeOf(run: RunRecord): Exclude<RunOutcome, "none"> | null {
  if (FAILED.has(run.status)) return "fail";
  if (run.status !== "succeeded") return null;
  return runWasHeld(run) || runWasTrial(run) ? "held" : "success";
}

export function successRate(counts: RunCounts): number | null {
  const decided = counts.success + counts.fail;
  return decided > 0 ? Math.round((counts.success / decided) * 100) : null;
}

export function countOutcomes(outcomes: readonly RunOutcome[]): RunCounts & { held: number } {
  const count = (outcome: RunOutcome) => outcomes.filter((entry) => entry === outcome).length;
  return { success: count("success"), fail: count("fail"), held: count("held") };
}

export function lastDays(history: readonly RunOutcome[], days = RUN_DAYS): RunOutcome[] {
  const recent = history.slice(-days);
  return [...Array.from({ length: days - recent.length }, (): RunOutcome => "none"), ...recent];
}

export function summarizeRuns(history: readonly RunOutcome[], days = RUN_DAYS): RunSummary {
  const window = lastDays(history, days);
  const counts = countOutcomes(window);
  return {
    days,
    ...counts,
    none: window.filter((entry) => entry === "none").length,
    rate: successRate(counts),
  };
}

export function runHistoryRate(
  history: readonly RunOutcome[],
  runs: readonly RunOutcome[],
): number | null {
  return runs.length > 0 ? successRate(countOutcomes(runs)) : summarizeRuns(history).rate;
}
