import { Button } from "@ui/atoms/button";
import type { Tone } from "@ui/atoms/pill";
import { RunBars } from "@ui/atoms/run-bars";
import { Skeleton } from "@ui/atoms/skeleton";
import { StatusDot } from "@ui/atoms/status-dot";
import { type RunOutcome, summarizeRuns } from "@ui/lib/run-history";
import { useI18n } from "@ui/lib/ui-context";
import { cn } from "@ui/lib/utils";
import type { ReactNode } from "react";

export interface RunHistoryRun {
  id: string;
  when: string;
  outcome: Exclude<RunOutcome, "none">;
  duration?: string | undefined;
  note?: string | undefined;
  action?: ReactNode;
  onOpen?: (() => void) | undefined;
}

const DOT_TONE = {
  success: "success",
  fail: "danger",
  held: "warning",
} as const satisfies Record<RunHistoryRun["outcome"], Tone>;

const FRAME = "flex min-w-0 flex-col gap-4 rounded-panel border bg-card p-4";
const FIGURES = "flex flex-wrap items-end gap-x-8 gap-y-3";
const RUN_LIST = "flex flex-col divide-y";
const RUN_ROW = "flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 py-2";
const LOADING_RUNS = 3;

function Figure({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex min-w-0 flex-col">
      <span className="text-xs text-muted-foreground">{label}</span>
      {value === null ? (
        <span className="flex h-7 items-center">
          <Skeleton className="h-5 w-12" />
        </span>
      ) : (
        <span className="text-lg font-semibold tabular-nums">{value}</span>
      )}
    </div>
  );
}

function RunHistoryLoading({ label }: { label: string }) {
  return (
    <>
      <span className="sr-only">{label}</span>
      <Skeleton aria-hidden className="h-14 w-full max-w-md" />
      <ul aria-hidden className={RUN_LIST}>
        {Array.from({ length: LOADING_RUNS }, (_, index) => (
          <li key={index} className={RUN_ROW}>
            <Skeleton className="size-2 rounded-full" />
            <Skeleton className={cn("h-5", index % 2 ? "w-28" : "w-36")} />
            <span className="flex-1" />
            <Skeleton className="h-4 w-10" />
          </li>
        ))}
      </ul>
    </>
  );
}

export function RunHistory({
  history,
  runs,
  total,
  average,
  onShowAll,
  status,
  loading = false,
  loadingLabel,
  className,
}: {
  history: readonly RunOutcome[];
  runs: readonly RunHistoryRun[];
  total?: number | undefined;
  average?: string | undefined;
  onShowAll?: (() => void) | undefined;
  status?: ReactNode;
  loading?: boolean;
  loadingLabel?: string | undefined;
  className?: string | undefined;
}) {
  const { t } = useI18n();
  const summary = summarizeRuns(history);
  const succeeded = runs.filter((run) => run.outcome === "success").length;
  const decided = runs.filter((run) => run.outcome !== "held").length;
  const rate = summary.rate ?? (decided > 0 ? Math.round((succeeded / decided) * 100) : null);
  const count = total ?? (runs.length > 0 ? runs.length : summary.success + summary.fail);
  return (
    <section
      aria-label={t.runs.title}
      data-slot="run-history"
      aria-busy={loading || undefined}
      className={cn(FRAME, className)}
    >
      <div className={FIGURES}>
        <Figure label={t.runs.count} value={loading ? null : String(count)} />
        <Figure label={t.runs.rate} value={loading ? null : rate === null ? "–" : `${rate} %`} />
        <Figure label={t.runs.average} value={loading ? null : (average ?? "–")} />
        {status ? (
          <div
            data-slot="run-history-status"
            className="flex flex-wrap items-center gap-2 self-center"
          >
            {status}
          </div>
        ) : null}
        {onShowAll ? (
          <Button type="button" variant="link" size="sm" className="ml-auto" onClick={onShowAll}>
            {t.runs.showAll}
          </Button>
        ) : null}
      </div>
      {loading ? (
        <RunHistoryLoading label={loadingLabel ?? t.collection.loading} />
      ) : (
        <RunBars history={history} size="large" />
      )}
      {loading ? null : runs.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t.runs.empty}</p>
      ) : (
        <ul aria-label={t.runs.recent} className={RUN_LIST}>
          {runs.map((run) => (
            <li key={run.id} className={RUN_ROW}>
              <StatusDot tone={DOT_TONE[run.outcome]} />
              <span className="sr-only">{t.runs.outcome[run.outcome]}</span>
              {run.onOpen ? (
                <button
                  type="button"
                  onClick={run.onOpen}
                  className="min-w-0 truncate text-left text-sm font-medium hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                >
                  {run.when}
                </button>
              ) : (
                <span className="min-w-0 truncate text-sm font-medium">{run.when}</span>
              )}
              {run.note ? (
                <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                  {run.note}
                </span>
              ) : (
                <span className="flex-1" />
              )}
              {run.duration ? (
                <span className="text-xs tabular-nums text-muted-foreground">{run.duration}</span>
              ) : null}
              {run.action}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
