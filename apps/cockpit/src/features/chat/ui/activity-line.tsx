import { cn } from "@ui/lib/utils";
import { useId, useMemo, useState } from "react";
import { LiveIndicator } from "@/components/cockpit/live-indicator";
import { useConnectorRecords } from "@/features/connectors";
import { useI18n } from "@/lib/i18n-context";
import { useNow } from "@/lib/use-now";
import { activityLine, type TurnActivity } from "../model/activity";
import {
  type ActivityNames,
  activitySentence,
  stepOutcomeKey,
  stepSentence,
} from "../model/activity-labels";
import { CHAT_QUIET_ROW } from "./rhythm";
import { StepIcon, StepToggleLabel } from "./step-group";

export function ChatActivityLine({
  activity,
  workflowNameFor,
}: {
  activity: TurnActivity;
  workflowNameFor: (slug: string) => string | null;
}) {
  const { t } = useI18n();
  const now = useNow(true);
  const [open, setOpen] = useState(false);
  const historyId = useId();
  const connectors = useConnectorRecords();
  const names = useMemo<ActivityNames>(() => {
    const byId = new Map(
      connectors.map((connector) => [connector.id, connector.display_name] as const),
    );
    return {
      connectorName: (id) => byId.get(id) ?? null,
      workflowName: workflowNameFor,
    };
  }, [connectors, workflowNameFor]);
  const line = activityLine(activity, now);
  const sentence = activitySentence(t, line, names);
  const history = activity.steps;
  const problems = history.filter((step) => step.ok === false).length;
  return (
    <div className="grid min-w-0 gap-1 text-sm text-muted-foreground" data-testid="chat-activity">
      <div className={cn(CHAT_QUIET_ROW, "flex-wrap")}>
        <LiveIndicator kind="spinner" testId="chat-activity-indicator" />
        <span
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className="min-w-0"
          data-testid="chat-activity-line"
          data-phase={line.now.kind}
          data-retry={line.retry ? line.retry.scope : undefined}
        >
          {sentence}
        </span>
        {line.idleMinutes !== null ? (
          <span className="tabular-nums" data-testid="chat-activity-idle">
            {`· ${t("chat.activity.idle", { minutes: String(line.idleMinutes) })}`}
          </span>
        ) : null}
        {history.length > 0 ? (
          <button
            type="button"
            className="inline-flex min-h-8 items-center gap-1.5 rounded-sm hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            aria-expanded={open}
            aria-controls={historyId}
            onClick={() => setOpen((value) => !value)}
            data-testid="chat-activity-history-toggle"
          >
            <StepToggleLabel total={history.length} problems={problems} open={open} />
          </button>
        ) : null}
      </div>
      {history.length > 0 ? (
        <ol
          id={historyId}
          hidden={!open}
          aria-label={t("chat.steps.list")}
          className="ms-1.5 grid gap-0.5 border-s ps-3 text-xs"
          data-testid="chat-activity-history"
        >
          {history.map((step) => (
            <li
              key={step.callId}
              className="flex min-h-7 min-w-0 items-center gap-x-2"
              data-testid="chat-activity-history-step"
              data-outcome={step.ok === false ? "failed" : step.endedAt === null ? "running" : "ok"}
            >
              <StepIcon
                state={step.ok === false ? "problem" : step.endedAt === null ? "running" : "ok"}
              />
              <span className="min-w-0 truncate text-foreground/80">
                {stepSentence(t, step, names)}
              </span>
              <span className={step.ok === false ? "text-warning-ink" : undefined}>
                {t(stepOutcomeKey(step))}
              </span>
              {step.endedAt !== null ? (
                <span className="tabular-nums">
                  {t("overview.recent.duration", {
                    seconds: String(
                      Math.max(0, Math.round((step.endedAt - step.startedAt) / 1000)),
                    ),
                  })}
                </span>
              ) : null}
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}
