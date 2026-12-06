import { Pill } from "@ui/atoms/pill";
import { ListRowsSkeleton } from "@ui/atoms/skeleton";
import { useI18n as useUiI18n } from "@ui/lib/ui-context";
import { EmptyState } from "@ui/molecules/empty-state";
import { Timeline } from "@ui/organisms/timeline";
import { CalendarClock, CalendarX2, Clock3, PauseCircle, Play } from "lucide-react";
import type { ReactNode } from "react";
import { Button, Loadable } from "@/components/cockpit/patterns";
import type { TranslationKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import { LiveScheduleRun } from "./LiveScheduleRun";
import { isLiveOccurrence, occurrenceLabel, occurrenceTone, offersRunNow } from "./schedule-model";
import { useScheduleOccurrences } from "./use-operations";

const icon = { ran: Play, late: Clock3, skipped: CalendarX2, held: PauseCircle } as const;

export function ScheduleHistory({
  subject,
  scheduled,
  onOpenRun,
  runNow,
}: {
  subject: { kind: "workflow" | "task"; id: string };
  scheduled: boolean;
  onOpenRun?: (runId: string) => void;
  runNow?: ReactNode;
}) {
  const { t, locale } = useI18n();
  const { lang } = useUiI18n();
  const data = useScheduleOccurrences(subject);
  const items = data.items;
  if (data.pending)
    return (
      <Loadable loading className="mt-6" skeleton={<ListRowsSkeleton rows={3} />}>
        {null}
      </Loadable>
    );
  if (data.failed)
    return (
      <EmptyState
        icon={CalendarClock}
        title={t("scheduleHistory.failed")}
        action={
          <Button variant="outline" size="sm" onClick={data.retry} data-testid="schedule-retry">
            {t("session.retry")}
          </Button>
        }
      />
    );
  if (!scheduled && !items.length)
    return (
      <EmptyState icon={CalendarClock} title={t("ops.sched.none")} text={t("ops.sched.noneText")} />
    );
  if (!items.length)
    return (
      <EmptyState icon={CalendarClock} title={t("ops.sched.title")} text={t("ops.sched.empty")} />
    );
  const clock = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" });
  const hm = (iso: string) => clock.format(new Date(iso));
  const latestFailed = runNow && offersRunNow(items) ? items[0]?.id : undefined;
  return (
    <div data-testid="schedule-history-timeline">
      <Timeline
        lang={lang}
        time={(iso) => t("ops.sched.due", { time: hm(iso) })}
        items={items.map((o) => ({
          id: o.id,
          at: o.due,
          tone: occurrenceTone(o),
          icon: icon[o.state],
          content: (
            <div
              className="flex flex-col gap-1"
              data-testid={`schedule-occurrence-${o.state}`}
              data-outcome={o.outcome ?? undefined}
            >
              <div className="flex flex-wrap items-center gap-2">
                <Pill tone={occurrenceTone(o)}>
                  {t(`ops.sched.state.${occurrenceLabel(o)}` as TranslationKey)}
                </Pill>
                <span className="text-xs text-muted-foreground">
                  {[
                    o.start
                      ? t("ops.sched.started", { time: hm(o.start) })
                      : o.reason
                        ? null
                        : t("ops.sched.notStarted"),
                    o.coversText,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                {o.runId && onOpenRun ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="ml-auto"
                    onClick={() => onOpenRun(o.runId ?? "")}
                    data-testid={`schedule-occurrence-open-${o.id}`}
                  >
                    {t("scheduleHistory.openRun")}
                  </Button>
                ) : null}
              </div>
              {isLiveOccurrence(o) ? (
                <LiveScheduleRun
                  executionId={o.executionId}
                  testId={`schedule-occurrence-live-${o.id}`}
                />
              ) : null}
              {o.reason ? <p className="text-sm">{o.reason}</p> : null}
              {o.failureText ? (
                <p className="text-sm" data-testid={`schedule-occurrence-failure-${o.id}`}>
                  {o.failureText}
                </p>
              ) : null}
              {o.id === latestFailed ? (
                <div data-testid="schedule-occurrence-run-now">{runNow}</div>
              ) : null}
            </div>
          ),
        }))}
      />
      {data.hasOlder ? (
        <Button
          variant="outline"
          size="sm"
          className="mt-4"
          disabled={data.loadingOlder}
          onClick={data.older}
          data-testid="schedule-history-older"
        >
          {t("scheduleHistory.older")}
        </Button>
      ) : null}
    </div>
  );
}
