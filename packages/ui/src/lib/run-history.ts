export const RUN_OUTCOMES = ["success", "fail", "held", "none"] as const;
export type RunOutcome = (typeof RUN_OUTCOMES)[number];

export interface RunSummary {
  days: number;
  success: number;
  fail: number;
  held: number;
  none: number;
  rate: number | null;
}

export const RUN_DAYS = 14;

export function lastDays(history: readonly RunOutcome[], days = RUN_DAYS): RunOutcome[] {
  const recent = history.slice(-days);
  return [...Array.from({ length: days - recent.length }, (): RunOutcome => "none"), ...recent];
}

export function summarizeRuns(history: readonly RunOutcome[], days = RUN_DAYS): RunSummary {
  const window = lastDays(history, days);
  const count = (outcome: RunOutcome) => window.filter((entry) => entry === outcome).length;
  const success = count("success");
  const fail = count("fail");
  const ran = success + fail;
  return {
    days,
    success,
    fail,
    held: count("held"),
    none: count("none"),
    rate: ran === 0 ? null : Math.round((success / ran) * 100),
  };
}
