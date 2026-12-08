import { cn } from "@ui/lib/utils";
import { Ban, Check, ChevronRight, CircleAlert, LoaderCircle } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { useI18n } from "@/lib/i18n-context";
import { CHAT_QUIET_ROW } from "./rhythm";

export type StepState = "ok" | "problem" | "running" | "neutral" | "skipped" | "stopped";

export interface StepLine {
  key: string;
  label: string;
  state: StepState;
  outcome: string | null;
  duration?: string | null;
  details?: ReactNode;
  testId?: string;
}

export function StepIcon({ state }: { state: StepState }) {
  if (state === "problem")
    return <CircleAlert aria-hidden="true" className="size-3.5 shrink-0 text-warning-ink" />;
  if (state === "skipped" || state === "stopped")
    return <Ban aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />;
  if (state === "running")
    return (
      <LoaderCircle aria-hidden="true" className="size-3.5 shrink-0 motion-safe:animate-spin" />
    );
  return (
    <Check
      aria-hidden="true"
      className={cn("size-3.5 shrink-0", state === "ok" ? "text-success-ink" : undefined)}
    />
  );
}

export function StepToggleLabel({
  total,
  problems,
  stopped = 0,
  open,
}: {
  total: number;
  problems: number;
  stopped?: number;
  open: boolean;
}) {
  const { t, tn } = useI18n();
  return (
    <>
      <span>{tn("chat.steps.count", total)}</span>
      {problems > 0 ? (
        <span className="text-warning-ink">{`· ${tn("chat.steps.problems", problems)}`}</span>
      ) : null}
      {stopped > 0 ? <span>{`· ${t("chat.steps.stopped")}`}</span> : null}
      <ChevronRight
        aria-hidden="true"
        className={cn(
          "size-3.5 shrink-0 transition-transform motion-reduce:transition-none",
          open && "rotate-90",
        )}
      />
    </>
  );
}

export function StepGroup({
  steps,
  testId,
  after,
}: {
  steps: readonly StepLine[];
  testId: string;
  after?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const problems = steps.filter((step) => step.state === "problem").length;
  const stopped = steps.filter((step) => step.state === "stopped").length;
  const running = steps.some((step) => step.state === "running");
  return (
    <div className="min-w-0" data-cockpit-ui="chat-steps" data-testid={testId}>
      <button
        type="button"
        className={cn(
          CHAT_QUIET_ROW,
          "rounded-sm hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring",
        )}
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((value) => !value)}
        data-testid={`${testId}-toggle`}
        data-problems={problems}
      >
        <StepIcon
          state={problems > 0 ? "problem" : running ? "running" : stopped > 0 ? "stopped" : "ok"}
        />
        <StepToggleLabel total={steps.length} problems={problems} stopped={stopped} open={open} />
      </button>
      <StepList id={listId} steps={steps} hidden={!open} testId={`${testId}-list`} />
      {after}
    </div>
  );
}

export function StepList({
  id,
  steps,
  hidden,
  testId,
}: {
  id: string;
  steps: readonly StepLine[];
  hidden: boolean;
  testId: string;
}) {
  const { t } = useI18n();
  return (
    <ol
      id={id}
      hidden={hidden}
      aria-label={t("chat.steps.list")}
      className="ms-1.5 mt-1 grid gap-0.5 border-s ps-3 text-xs text-muted-foreground"
      data-testid={testId}
    >
      {steps.map((step) => (
        <StepRow key={step.key} step={step} />
      ))}
    </ol>
  );
}

function StepRow({ step }: { step: StepLine }) {
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const line = (
    <>
      <StepIcon state={step.state} />
      <span className="min-w-0 truncate text-foreground/80">{step.label}</span>
      {step.outcome ? (
        <span className={step.state === "problem" ? "text-warning-ink" : undefined}>
          {step.outcome}
        </span>
      ) : null}
      {step.duration ? <span className="tabular-nums">{step.duration}</span> : null}
    </>
  );
  return (
    <li className="min-w-0" data-testid={step.testId} data-outcome={step.state}>
      {step.details ? (
        <>
          <button
            type="button"
            className="flex min-h-7 w-full min-w-0 items-center gap-2 rounded-sm text-start hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            aria-expanded={open}
            aria-controls={detailsId}
            onClick={() => setOpen((value) => !value)}
            data-testid={`${step.testId}-toggle`}
          >
            {line}
            <ChevronRight
              aria-hidden="true"
              className={cn(
                "ms-auto size-3.5 shrink-0 transition-transform motion-reduce:transition-none",
                open && "rotate-90",
              )}
            />
          </button>
          <div id={detailsId} hidden={!open} className="grid gap-3 py-2 ps-5">
            {open ? step.details : null}
          </div>
        </>
      ) : (
        <div className="flex min-h-7 min-w-0 items-center gap-2">{line}</div>
      )}
    </li>
  );
}

export function Receipt({
  text,
  detail,
  testId,
}: {
  text: string;
  detail?: string | null;
  testId: string;
}) {
  return (
    <div className="min-w-0" data-cockpit-ui="chat-receipt" data-testid={testId}>
      <p className={CHAT_QUIET_ROW}>
        <Check aria-hidden="true" className="size-3.5 shrink-0 text-success-ink" />
        <span className="min-w-0 [overflow-wrap:anywhere]">{text}</span>
      </p>
      {detail ? (
        <p className="ps-5 text-xs text-muted-foreground whitespace-pre-line [overflow-wrap:anywhere]">
          {detail}
        </p>
      ) : null}
    </div>
  );
}
