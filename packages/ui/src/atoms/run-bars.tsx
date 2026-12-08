import { lastDays, RUN_DAYS, type RunOutcome, summarizeRuns } from "@ui/lib/run-history";
import { useI18n } from "@ui/lib/ui-context";
import { cn } from "@ui/lib/utils";

const BAR: Record<RunOutcome, string> = {
  success: "bg-success",
  fail: "bg-destructive",
  held: "bg-warning",
  none: "bg-border",
};
const HEIGHT = { mini: "h-[18px]", large: "h-14" } as const;
const NONE_HEIGHT = { mini: "h-1", large: "h-3" } as const;

export function RunBars({
  history,
  size = "mini",
  days = RUN_DAYS,
  className,
}: {
  history: readonly RunOutcome[];
  size?: keyof typeof HEIGHT;
  days?: number;
  className?: string | undefined;
}) {
  const { t } = useI18n();
  const summary = summarizeRuns(history, days);
  const label =
    summary.success + summary.fail + summary.held === 0
      ? t.runs.none(days)
      : t.runs.summary(days, summary.success, summary.fail, summary.held);
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      data-slot="run-bars"
      className={cn(
        "inline-flex items-end gap-0.5",
        HEIGHT[size],
        size === "mini" ? "w-28" : "w-full max-w-md",
        className,
      )}
    >
      {lastDays(history, days).map((outcome, index) => (
        <span
          key={index}
          data-outcome={outcome}
          className={cn(
            "min-w-1 max-w-5 flex-1 rounded-[3px]",
            BAR[outcome],
            outcome === "none" ? NONE_HEIGHT[size] : "h-full",
          )}
        />
      ))}
    </span>
  );
}
