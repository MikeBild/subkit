import type { Tone } from "@ui/atoms/pill";
import {
  FAILED_RUN_STATUSES,
  FINISHED_RUN_STATUSES,
  type RunOutcome,
  type RunRecord,
  runOutcomeOf,
  runWasHeld,
  successRate,
} from "@ui/lib/run-history";
import { isLiveRun, runTone } from "@/features/operations";
import type { TranslationKey } from "@/lib/i18n";
import { runStateLabel } from "@/lib/status-label";

type Translate = (key: TranslationKey) => string;
type Run = RunRecord & { id: string };

export interface CompactHistoryRun {
  id: string;
  outcome: Exclude<RunOutcome, "none">;
  note: string | undefined;
}

export interface PanelHistoryRun {
  id: string;
  tone: Tone;
  pulse: boolean;
  label: string;
}

export type WeekCountKind = "total" | "failed" | "finished" | "held" | "trial";

export interface WeekCounts {
  finished: number | undefined;
  failed: number | undefined;
  held: number | undefined;
  trial: number | undefined;
}

export function finishedRuns<T extends RunRecord>(runs: readonly T[]): T[] {
  return runs.filter((run) => runOutcomeOf(run) !== null);
}

export function compactHistoryRun(run: Run, t: Translate): CompactHistoryRun {
  return {
    id: run.id,
    outcome: runOutcomeOf(run) ?? "fail",
    note: runWasHeld(run) ? runStateLabel(t, run) : undefined,
  };
}

export function panelHistoryRun(run: Run, t: Translate): PanelHistoryRun {
  return {
    id: run.id,
    tone: runWasHeld(run) ? "warning" : runTone(run.status),
    pulse: isLiveRun(run.status),
    label: runStateLabel(t, run),
  };
}

export function weekCountQuery(kind: WeekCountKind): {
  status?: string;
  held_effects?: "true" | "false";
  hold_writes?: "true";
} {
  switch (kind) {
    case "failed":
      return { status: FAILED_RUN_STATUSES.join(",") };
    case "finished":
      return { status: FINISHED_RUN_STATUSES.join(",") };
    case "held":
      return { status: "succeeded", held_effects: "true" };
    case "trial":
      return { status: "succeeded", held_effects: "false", hold_writes: "true" };
    default:
      return {};
  }
}

export function weekSuccessRate(counts: WeekCounts): number | null {
  const { finished, failed, held, trial } = counts;
  if (finished === undefined || failed === undefined || held === undefined || trial === undefined)
    return null;
  return successRate({ success: Math.max(0, finished - failed - held - trial), fail: failed });
}
