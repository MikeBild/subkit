import { Button } from "@ui/atoms/button";
import { RunBars } from "@ui/atoms/run-bars";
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

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-lg font-semibold tabular-nums">{value}</span>
    </div>
  );
}

export function RunHistory({
  history,
  runs,
  total,
  average,
  onShowAll,
  status,
  className,
}: {
  history: readonly RunOutcome[];
  runs: readonly RunHistoryRun[];
  total?: number | undefined;
  average?: string | undefined;
  onShowAll?: (() => void) | undefined;
  status?: ReactNode;
  className?: string | undefined;
}) {
  const { t } = useI18n();
  const summary = summarizeRuns(history);
  const succeeded = runs.filter((run) => run.outcome === "success").length;
  const rate =
    summary.rate ?? (runs.length > 0 ? Math.round((succeeded / runs.length) * 100) : null);
  const count = total ?? (runs.length > 0 ? runs.length : summary.success + summary.fail);
  return (
    <section
      aria-label={t.runs.title}
      data-slot="run-history"
      className={cn("flex min-w-0 flex-col gap-4 rounded-panel border bg-card p-4", className)}
    >
      <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
        <Figure label={t.runs.count} value={String(count)} />
        <Figure label={t.runs.rate} value={rate === null ? "–" : `${rate} %`} />
        <Figure label={t.runs.average} value={average ?? "–"} />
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
      <RunBars history={history} size="large" />
      {runs.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t.runs.empty}</p>
      ) : (
        <ul aria-label={t.runs.recent} className="flex flex-col divide-y">
          {runs.map((run) => (
            <li key={run.id} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <StatusDot tone={run.outcome === "success" ? "success" : "danger"} />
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
