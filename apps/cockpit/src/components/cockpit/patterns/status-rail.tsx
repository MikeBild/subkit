import {
  STATUS_ICON,
  STATUS_MOTION,
  STATUS_TONE,
  type StatusState,
} from "@ui/lib/status-vocabulary";
import { cn } from "@ui/lib/utils";
import {
  type RailStep,
  StatusRail as RailView,
  type StatusRailSize,
} from "@ui/molecules/status-rail";
import type { StepState } from "@ui/organisms/step-graph";
import type { ReactNode } from "react";
import type { Translate, TranslationKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";

export type { RailStep, StatusRailSize };

const STATE_KEYS: Record<StatusState, TranslationKey> = {
  preparing: "status.v.preparing",
  running: "status.v.running",
  you: "status.v.you",
  service: "status.v.service",
  done: "status.v.done",
  failed: "status.v.failed",
  stopped: "status.v.stopped",
};

export function statusStateKey(state: StatusState): TranslationKey {
  return STATE_KEYS[state];
}

export function statusStateWord(t: Translate, state: StatusState): string {
  return t(STATE_KEYS[state]);
}

export function railStepWords(t: Translate): Record<StepState, string> {
  return {
    done: t("status.rail.step.done"),
    active: t("status.rail.step.current"),
    pending: t("status.rail.step.next"),
    failed: t("status.rail.step.failed"),
    waiting: t("status.rail.step.waiting"),
  };
}

/**
 * The rail of a turn, run or task in the Cockpit. Pass the state from the shared status
 * vocabulary; the label defaults to its word („Läuft“, „Wartet auf dich“ …).
 */
export function StatusRail({
  state,
  steps = [],
  label,
  size = "sm",
  title,
  aside,
  live,
  testId,
  className,
}: {
  state: StatusState;
  steps?: readonly RailStep[];
  label?: ReactNode;
  size?: StatusRailSize;
  title?: string;
  aside?: ReactNode;
  live?: boolean;
  testId?: string;
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <RailView
      state={state}
      steps={steps}
      label={label ?? statusStateWord(t, state)}
      stepWords={railStepWords(t)}
      railLabel={t("status.rail.label")}
      size={size}
      {...(title ? { title } : {})}
      {...(aside ? { aside } : {})}
      {...(live === undefined ? {} : { live })}
      {...(testId ? { testId } : {})}
      {...(className ? { className } : {})}
    />
  );
}

const ICON_TONE: Record<ReturnType<typeof toneOf>, string> = {
  info: "text-info-ink",
  accent: "text-info-ink",
  warn: "text-warning-ink",
  ok: "text-success-ink",
  error: "text-destructive-ink",
  neutral: "text-muted-foreground",
};

function toneOf(state: StatusState) {
  return STATUS_TONE[state];
}

/** The vocabulary icon of a state, for counts and lists where a full rail would not fit. */
export function StatusIcon({ state, className }: { state: StatusState; className?: string }) {
  const Icon = STATUS_ICON[state];
  const motion = STATUS_MOTION[state];
  return (
    <Icon
      aria-hidden="true"
      data-state={state}
      className={cn(
        "size-4 shrink-0",
        ICON_TONE[toneOf(state)],
        motion === "spin" && "motion-safe:animate-spin",
        motion === "pulse" && "motion-safe:animate-pulse",
        className,
      )}
    />
  );
}
