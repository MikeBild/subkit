import type { components } from "@cli-core/engine-api/openapi";
import { useQuery } from "@tanstack/react-query";
import { STATUS_PILL_TONE } from "@ui/lib/status-vocabulary";
import { cn } from "@ui/lib/utils";
import { InfiniteSentinel } from "@ui/molecules/infinite-sentinel";
import { Timeline, type TimelineItem, TimelineRow, TimelineSkeleton } from "@ui/organisms/timeline";
import { type ReactNode, useMemo, useState } from "react";
import { apiCall } from "@/api/call";
import { useActorDirectory } from "@/app/actor-directory";
import { DataState, FilterBar, statusTone, TabBody } from "@/components/cockpit/patterns";
import { DurationBars, durationBars } from "@/features/operations";
import {
  failedStatusesFor,
  formatRunDuration,
  isExecutionRecord,
  RUN_STATUSES,
  runCaller,
  runDisplayState,
  runDurationMs,
} from "@/features/runs";
import { useOpenRunSheet } from "@/features/workflows/hooks/run-sheet";
import {
  averageDurationMs,
  type DayLabel,
  groupRunsByDay,
  runStartedAt,
  successRate,
} from "@/features/workflows/model/workflow-flow";
import { causeClassLabel } from "@/lib/cause-class";
import { LOCALE_TAGS, type TranslationKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import { statusLabel } from "@/lib/status-label";
import { useInfiniteList } from "@/lib/use-infinite-list";

type ExecutionListItem = components["schemas"]["ExecutionListItem"];

const PAGE_SIZE = 25;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function useWeek(workflowId: string): {
  total: number | undefined;
  failed: number | undefined;
  finished: number | undefined;
  held: number | undefined;
  summary: string | null;
} {
  const { t } = useI18n();
  const [from] = useState(() => new Date(Date.now() - WEEK_MS).toISOString());
  const scope = { workflow_id: workflowId, started_from: from };
  const week = useQuery({
    queryKey: ["workflow-runs-week", workflowId, from],
    queryFn: () => apiCall("get", "/v1/executions", { query: { ...scope, limit: 1 } }),
  });
  const failedStatuses = failedStatusesFor("all");
  const failed = useQuery({
    queryKey: ["workflow-runs-week", workflowId, from, failedStatuses],
    queryFn: () =>
      apiCall("get", "/v1/executions", {
        query: { ...scope, status: failedStatuses ?? "", limit: 1 },
      }),
  });
  const finished = useQuery({
    queryKey: ["workflow-runs-week", workflowId, from, "finished"],
    queryFn: () =>
      apiCall("get", "/v1/executions", {
        query: { ...scope, status: "succeeded,failed,aborted,timed_out", limit: 1 },
      }),
  });
  const held = useQuery({
    queryKey: ["workflow-runs-week", workflowId, from, "held"],
    queryFn: () =>
      apiCall("get", "/v1/executions", {
        query: { ...scope, status: "succeeded", held_effects: "true", limit: 1 },
      }),
  });
  const summary = weekSummary(week.data?.total, failed.data?.total);
  return {
    total: week.data?.total,
    failed: failed.data?.total,
    finished: finished.data?.total,
    held: held.data?.total,
    summary: summary ? t(summary.key, summary.values) : null,
  };
}

export function weekSummary(
  total: number | undefined,
  failed: number | undefined,
): { key: TranslationKey; values: Record<string, number> } | null {
  if (typeof total !== "number") return null;
  const one = total === 1;
  if (typeof failed !== "number")
    return {
      key: one ? "workflowRuns.weekTotal.one" : "workflowRuns.weekTotal.other",
      values: { count: total },
    };
  return {
    key: one ? "workflowRuns.week.one" : "workflowRuns.week.other",
    values: { count: total, failed },
  };
}

function Tile({
  label,
  value,
  alert,
  testId,
}: {
  label: string;
  value: string;
  alert?: boolean;
  testId: string;
}) {
  return (
    <div className="flex flex-col rounded-md border px-3 py-2" data-testid={testId}>
      <span className="text-xs text-muted-foreground">{label}</span>
      <span
        className={cn("text-lg font-semibold tabular-nums", alert && "text-destructive")}
        data-slot="tile-value"
      >
        {value}
      </span>
    </div>
  );
}

function useDayLabel(): (label: DayLabel) => string {
  const { t, locale } = useI18n();
  const format = useMemo(
    () =>
      new Intl.DateTimeFormat(LOCALE_TAGS[locale], {
        weekday: "long",
        day: "2-digit",
        month: "2-digit",
      }),
    [locale],
  );
  return (label) =>
    label.kind === "today"
      ? t("workflowRuns.today")
      : label.kind === "yesterday"
        ? t("workflowRuns.yesterday")
        : format.format(label.date);
}

export function WorkflowRuns({
  workflowId,
  emptyAction,
}: {
  workflowId: string;
  emptyAction?: ReactNode;
}) {
  const { t, locale, dateTime } = useI18n();
  const sheets = useOpenRunSheet();
  const directory = useActorDirectory(true);
  const dayLabel = useDayLabel();
  const [status, setStatus] = useState("all");
  const week = useWeek(workflowId);
  const list = useInfiniteList<ExecutionListItem>(
    "/v1/executions",
    { workflow_id: workflowId, status: status === "all" ? null : status },
    { limit: PAGE_SIZE },
  );
  const { query } = list;
  const rows = list.items.filter((item): item is ExecutionListItem => isExecutionRecord(item));
  const clock = useMemo(
    () => new Intl.DateTimeFormat(LOCALE_TAGS[locale], { hour: "2-digit", minute: "2-digit" }),
    [locale],
  );
  const average = averageDurationMs(rows.map((run) => runDurationMs(run)));
  const rate = successRate(week.finished, week.failed, week.held);
  const days = groupRunsByDay(rows, new Date());
  const dayOfRun = new Map(
    days.flatMap((group) => group.items.map((run) => [run.id, group] as const)),
  );
  const items: TimelineItem[] = days.flatMap((group) =>
    group.items.map((run, index) => {
      const duration = runDurationMs(run);
      const cause = run.failure?.cause_class;
      const caller = runCaller(run, directory, t);
      const started = runStartedAt(run);
      const displayState = runDisplayState(run.status, undefined, run.held_effects);
      const tone = displayState === "held" ? "warn" : statusTone(displayState);
      const testId = `workflow-run-${group.key}-${index}`;
      return {
        id: run.id,
        at: started,
        tone: STATUS_PILL_TONE[tone],
        testId,
        content: (
          <TimelineRow
            title={displayState === "held" ? t("runs.list.held") : statusLabel(t, displayState)}
            meta={cause && cause !== "ok" ? causeClassLabel(cause, t).text : undefined}
            aside={
              <>
                <span className="hidden w-40 truncate text-right text-xs text-muted-foreground sm:inline">
                  {caller.who}
                </span>
                <span className="w-14 text-right text-xs tabular-nums text-muted-foreground">
                  {duration === null ? "—" : formatRunDuration(locale, duration)}
                </span>
              </>
            }
            onOpen={() => sheets.run(run.id)}
            label={t("workflowRuns.open", {
              when: dateTime(started),
              status: displayState === "held" ? t("runs.list.held") : statusLabel(t, displayState),
            })}
            testId={testId}
          />
        ),
      };
    }),
  );
  return (
    <TabBody testId="workflow-history" summary={week.summary ?? t("workflowRuns.title")}>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="workflow-runs-tiles">
        <Tile
          label={t("workflowRuns.tile.runs")}
          value={week.total === undefined ? "—" : String(week.total)}
          testId="workflow-runs-tile-runs"
        />
        <Tile
          label={t("workflowRuns.tile.rate")}
          value={rate === null ? "—" : `${rate}\u00a0%`}
          testId="workflow-runs-tile-rate"
        />
        <Tile
          label={t("workflowRuns.tile.duration")}
          value={average === null ? "—" : formatRunDuration(locale, average)}
          testId="workflow-runs-tile-duration"
        />
        <Tile
          label={t("workflowRuns.tile.failed")}
          value={week.failed === undefined ? "—" : String(week.failed)}
          alert={(week.failed ?? 0) > 0}
          testId="workflow-runs-tile-failed"
        />
      </div>
      <DurationBars data={durationBars(rows)} />
      <div className="flex flex-col gap-4" data-testid="workflow-recent-runs">
        <FilterBar
          selects={[
            {
              value: status,
              onChange: setStatus,
              label: t("catalog.filterStatus"),
              testId: "workflow-runs-status",
              options: [
                { value: "all", label: t("catalog.allStatuses") },
                ...RUN_STATUSES.map((value) => ({ value, label: statusLabel(t, value) })),
              ],
            },
          ]}
        />
        {query.error ? (
          <DataState
            state="error"
            line={t("runs.detail.loadFailed")}
            onRetry={() => void query.refetch()}
            testId="workflow-runs-error"
          />
        ) : query.isPending ? (
          <TimelineSkeleton
            rows={3}
            label={t("platform.inProgress")}
            testId="workflow-runs-loading"
          />
        ) : rows.length === 0 ? (
          <DataState
            state="empty"
            line={t(status === "all" ? "detail.noRuns" : "resource.noMatches")}
            action={status === "all" ? emptyAction : undefined}
            testId="workflow-runs-empty"
          />
        ) : (
          <>
            <Timeline
              items={items}
              lang={locale === "de" ? "de" : "en"}
              time={(at) => clock.format(new Date(at))}
              groupOf={(item) => {
                const group = dayOfRun.get(item.id);
                return { key: group?.key ?? "", label: group ? dayLabel(group.label) : "" };
              }}
              testId="workflow-runs-timeline"
            />
            <InfiniteSentinel infinite={list.infinite} testId="workflow-runs-more" />
          </>
        )}
      </div>
    </TabBody>
  );
}
