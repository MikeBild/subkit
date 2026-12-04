import {
  STATUS_ICON,
  STATUS_MOTION,
  type StatusState,
  type StepState,
} from "@ui/lib/status-vocabulary";
import { cn } from "@ui/lib/utils";
import { Hand, X } from "lucide-react";
import type { ReactNode } from "react";

/**
 * A compact progress rail (inline: it fits inside a sentence, a strip or a list row): one marker per step, joined by a line, with the state label
 * beside it. It replaces status sentences: the rail shows where a turn, run or task stands,
 * the label names the state in the shared vocabulary. Markers carry no meaning by color
 * alone: every step also has a hidden text, and the current one carries `aria-current`.
 */
export interface RailStep {
  label: string;
  state: StepState;
}

export type StatusRailSize = "xs" | "sm";

/** The most steps a rail shows; longer runs show the window around the current step. */
export const RAIL_MAX_STEPS = 7;

export function railWindow<T extends { state: StepState }>(
  steps: readonly T[],
  max: number = RAIL_MAX_STEPS,
): { steps: readonly T[]; offset: number } {
  if (steps.length <= max) return { steps, offset: 0 };
  const current = steps.findIndex((step) => step.state !== "done");
  const focus = current < 0 ? steps.length - 1 : current;
  const offset = Math.min(Math.max(0, focus - Math.floor(max / 2)), steps.length - max);
  return { steps: steps.slice(offset, offset + max), offset };
}

const MARKER_SIZE: Record<StatusRailSize, string> = {
  xs: "size-2",
  sm: "size-3",
};

const ICON_MARKER_SIZE: Record<StatusRailSize, string> = {
  xs: "size-3 [&_svg]:size-2",
  sm: "size-4 [&_svg]:size-2.5",
};

const LINE: Record<StatusRailSize, string> = {
  xs: "w-2",
  sm: "w-4",
};

function Marker({
  state,
  size,
  motion,
}: {
  state: StepState;
  size: StatusRailSize;
  motion: "pulse" | "spin" | "none";
}) {
  if (state === "failed")
    return (
      <span
        aria-hidden="true"
        className={cn(
          "inline-grid shrink-0 place-items-center rounded-full bg-destructive text-destructive-foreground",
          ICON_MARKER_SIZE[size],
        )}
      >
        <X strokeWidth={3} />
      </span>
    );
  if (state === "waiting")
    return (
      <span
        aria-hidden="true"
        className={cn(
          "inline-grid shrink-0 place-items-center rounded-full bg-accent text-accent-foreground",
          ICON_MARKER_SIZE[size],
        )}
      >
        <Hand strokeWidth={3} />
      </span>
    );
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-block shrink-0 rounded-full",
        MARKER_SIZE[size],
        state === "done" && "bg-accent",
        state === "active" &&
          "bg-accent ring-2 ring-accent/30 ring-offset-1 ring-offset-background",
        state === "active" && motion === "pulse" && "motion-safe:animate-pulse",
        state === "pending" && "border border-muted-foreground/50 bg-background",
      )}
    />
  );
}

export function StatusRail({
  steps,
  state,
  label,
  stepWords,
  railLabel,
  size = "sm",
  title,
  aside,
  live = true,
  testId,
  className,
}: {
  steps: readonly RailStep[];
  /** The overall state from the shared vocabulary; it picks the motion of the label icon. */
  state: StatusState;
  /** The visible label beside the rail, such as „Schritt 3/5 · GitHub“. */
  label: ReactNode;
  /** Screen-reader words for each step state, such as „erledigt“ or „aktuell“. */
  stepWords: Record<StepState, string>;
  /** Accessible name of the step list, such as „Fortschritt“. */
  railLabel: string;
  size?: StatusRailSize;
  /** Extra detail on hover, such as durations. */
  title?: string;
  aside?: ReactNode;
  /** Announces label changes politely; switch off where a parent region already does. */
  live?: boolean;
  testId?: string;
  className?: string;
}) {
  const view = railWindow(steps);
  const motion = STATUS_MOTION[state];
  const Icon = STATUS_ICON[state];
  return (
    <span
      role={live ? "status" : undefined}
      aria-live={live ? "polite" : undefined}
      aria-atomic={live ? "true" : undefined}
      data-slot="status-rail"
      data-state={state}
      data-size={size}
      data-testid={testId}
      title={title}
      className={cn(
        "inline-flex min-w-0 max-w-full items-center gap-2",
        size === "xs" ? "text-xs" : "text-sm",
        className,
      )}
    >
      {view.steps.length > 0 ? (
        <span
          role="list"
          aria-label={railLabel}
          className="flex shrink-0 items-center"
          data-slot="status-rail-steps"
        >
          {view.steps.map((step, index) => {
            const current =
              step.state === "active" || step.state === "waiting" || step.state === "failed";
            return (
              <span
                role="listitem"
                key={`${view.offset + index}`}
                aria-current={current ? "step" : undefined}
                data-state={step.state}
                className="flex items-center"
              >
                {index > 0 ? (
                  <span
                    aria-hidden="true"
                    className={cn(
                      "h-px",
                      LINE[size],
                      step.state === "pending" ? "bg-border" : "bg-accent",
                    )}
                  />
                ) : null}
                <Marker state={step.state} size={size} motion={motion} />
                <span className="sr-only">{`${step.label}: ${stepWords[step.state]}`}</span>
              </span>
            );
          })}
        </span>
      ) : (
        <Icon
          aria-hidden="true"
          className={cn(
            "size-4 shrink-0 text-muted-foreground",
            motion === "spin" && "motion-safe:animate-spin",
            motion === "pulse" && "motion-safe:animate-pulse",
          )}
        />
      )}
      <span className="min-w-0 truncate font-medium" data-slot="status-rail-label">
        {label}
      </span>
      {aside}
    </span>
  );
}
