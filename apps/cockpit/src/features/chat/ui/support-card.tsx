import { Button } from "@ui/atoms/button";
import { Pill, type Tone } from "@ui/atoms/pill";
import { Textarea } from "@ui/atoms/textarea";
import type { StatusState } from "@ui/lib/status-vocabulary";
import { cn } from "@ui/lib/utils";
import { BusyButton } from "@ui/molecules/busy-button";
import { StatusRail } from "@ui/molecules/status-rail";
import { LifeBuoy } from "lucide-react";
import { useId } from "react";
import { absolute, workflowHref } from "@/app/links";
import { useI18n } from "@/lib/i18n-context";
import {
  SUPPORT_RAIL,
  type SupportPhase,
  type SupportReply,
  type SupportToggle,
  supportRailState,
} from "../model/support";

export interface SupportCardChips {
  readonly context: readonly string[];
  readonly lastError: string | null;
  readonly diagnostics: boolean;
  readonly screenshot: boolean | null;
}

export interface SupportCardProps {
  readonly phase: SupportPhase;
  readonly problem: string;
  readonly editing: boolean;
  readonly chips: SupportCardChips;
  readonly reply: SupportReply | null;
  readonly refused?: boolean;
  readonly approvalNeeded?: { readonly workflowId: string } | null;
  readonly onType: (problem: string) => void;
  readonly onToggle: (chip: SupportToggle) => void;
  readonly onEditing: (editing: boolean) => void;
  readonly onSend: () => void;
  readonly onDismiss: () => void;
  readonly onReply?: (() => void) | undefined;
  readonly onResolve?: (() => void) | undefined;
  readonly onOpenForm?: (() => void) | undefined;
  readonly testId?: string;
}

const PHASE_TONE = {
  draft: "info",
  sending: "info",
  queued: "warning",
  sent: "info",
  inProgress: "info",
  answered: "success",
  failed: "danger",
} as const satisfies Record<SupportPhase, Tone>;

const RAIL_STATE = {
  draft: "you",
  sending: "running",
  queued: "service",
  sent: "service",
  inProgress: "running",
  answered: "done",
  failed: "failed",
} as const satisfies Record<SupportPhase, StatusState>;

function Chip({
  label,
  title,
  pressed,
  onToggle,
}: {
  label: string;
  title: string;
  pressed: boolean;
  onToggle?: (() => void) | undefined;
}) {
  const className = cn(
    "inline-flex h-7 items-center rounded-full border px-3 text-xs font-medium",
    pressed
      ? "border-accent/40 bg-accent/10 text-foreground"
      : "border-border bg-background text-muted-foreground",
  );
  if (!onToggle)
    return (
      <span className={className} title={title}>
        {label}
      </span>
    );
  return (
    <button
      data-testid="support-chip"
      type="button"
      aria-pressed={pressed}
      title={title}
      onClick={onToggle}
      className={cn(className, "cursor-pointer hover:bg-muted")}
    >
      {label}
    </button>
  );
}

export function SupportCard({
  phase,
  problem,
  editing,
  chips,
  reply,
  refused = false,
  approvalNeeded = null,
  onType,
  onToggle,
  onEditing,
  onSend,
  onDismiss,
  onReply,
  onResolve,
  onOpenForm,
  testId = "support-card",
}: SupportCardProps) {
  const { t } = useI18n();
  const fieldId = useId();
  const writable = phase === "draft" || phase === "failed";
  const delivered = phase === "sent" || phase === "inProgress" || phase === "answered";
  const toggle = writable ? onToggle : null;
  return (
    <article
      aria-label={t("support.title")}
      data-testid={testId}
      data-phase={phase}
      className="flex flex-col gap-3 rounded-xl border border-accent/30 bg-card p-4"
    >
      <header className="flex items-center gap-2">
        <span
          aria-hidden="true"
          className="inline-flex size-8 items-center justify-center rounded-md bg-accent/10 text-accent-foreground"
        >
          <LifeBuoy className="size-4" />
        </span>
        <span className="flex-1 text-sm font-semibold">{t("support.title")}</span>
        <Pill tone={PHASE_TONE[phase]}>{t(`support.phase.${phase}`)}</Pill>
      </header>
      {phase === "draft" && approvalNeeded ? (
        <p className="text-xs text-muted-foreground" data-testid={`${testId}-approval`}>
          {t("support.approvalHint")}{" "}
          <a
            className="underline"
            href={absolute(workflowHref(approvalNeeded.workflowId))}
            data-testid={`${testId}-approval-link`}
          >
            {t("support.approvalLink")}
          </a>
        </p>
      ) : null}
      {writable && editing ? (
        <>
          <label htmlFor={fieldId} className="sr-only">
            {t("support.problem")}
          </label>
          <Textarea
            id={fieldId}
            rows={3}
            value={problem}
            placeholder={t("support.placeholder")}
            onChange={(event) => onType(event.target.value)}
            data-testid={`${testId}-problem`}
          />
        </>
      ) : (
        <p className="text-sm" data-testid={`${testId}-text`}>
          {problem.trim() || t("support.empty")}
        </p>
      )}
      <ul aria-label={t("support.chips")} className="flex flex-wrap gap-2">
        {chips.context.map((label) => (
          <li key={label}>
            <Chip label={label} title={t("support.chip.context")} pressed />
          </li>
        ))}
        <li>
          <Chip
            label={t("support.chip.diagnostics")}
            title={t("support.chip.diagnosticsHint")}
            pressed={chips.diagnostics}
            onToggle={toggle ? () => toggle("diagnostics") : undefined}
          />
        </li>
        {chips.screenshot === null ? null : (
          <li>
            <Chip
              label={t("support.chip.screenshot")}
              title={t("support.chip.screenshotHint")}
              pressed={chips.screenshot}
              onToggle={toggle ? () => toggle("screenshot") : undefined}
            />
          </li>
        )}
        {chips.lastError ? (
          <li>
            <Chip
              label={t("support.chip.lastError")}
              title={t("support.chip.lastErrorHint")}
              pressed
            />
          </li>
        ) : null}
      </ul>
      {delivered || phase === "queued" ? (
        <StatusRail
          size="xs"
          state={RAIL_STATE[phase]}
          label={t(`support.phase.${phase}`)}
          railLabel={t("support.rail")}
          stepWords={{
            done: t("support.phase.sent"),
            active: t("support.phase.inProgress"),
            pending: t("support.phase.draft"),
            waiting: t("support.phase.queued"),
            failed: t("support.phase.failed"),
          }}
          steps={SUPPORT_RAIL.map((step) => ({
            label: t(`support.phase.${step}`),
            state: phase === "queued" ? "pending" : supportRailState(phase, step),
          }))}
          testId={`${testId}-rail`}
        />
      ) : null}
      {phase === "queued" ? (
        <p className="text-xs text-muted-foreground">{t("support.queuedHint")}</p>
      ) : null}
      {phase === "failed" ? (
        <p role="alert" className="text-xs text-destructive-ink">
          {t(refused ? "support.refusedHint" : "support.failedHint")}
        </p>
      ) : null}
      {reply ? (
        <blockquote
          className="border-l-2 border-accent/40 py-1 pl-3 text-sm"
          data-testid={`${testId}-reply`}
        >
          <span className="block text-xs font-semibold">
            {t("support.replyFrom", { time: reply.at ?? "" })}
          </span>
          {reply.text}
        </blockquote>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {writable ? (
          <>
            <BusyButton
              busy={false}
              busyLabel={t("support.sending")}
              size="sm"
              disabled={!problem.trim()}
              onClick={onSend}
              data-testid={`${testId}-send`}
            >
              {t(phase === "failed" ? "support.retry" : "support.send")}
            </BusyButton>
            <Button
              data-testid={`${testId}-edit`}
              size="sm"
              variant="outline"
              onClick={() => onEditing(!editing)}
            >
              {t(editing ? "support.editDone" : "support.edit")}
            </Button>
            {phase === "failed" && onOpenForm ? (
              <Button
                data-testid={`${testId}-open-form`}
                size="sm"
                variant="outline"
                onClick={onOpenForm}
              >
                {t("support.openForm")}
              </Button>
            ) : null}
            <Button data-testid={`${testId}-dismiss`} size="sm" variant="ghost" onClick={onDismiss}>
              {t("support.notNow")}
            </Button>
          </>
        ) : null}
        {phase === "sending" ? (
          <BusyButton busy busyLabel={t("support.sending")} size="sm">
            {t("support.send")}
          </BusyButton>
        ) : null}
        {phase === "queued" || phase === "sent" || phase === "inProgress" ? (
          <Button data-testid={`${testId}-dismiss`} size="sm" variant="ghost" onClick={onDismiss}>
            {t("support.notNow")}
          </Button>
        ) : null}
        {phase === "answered" ? (
          <>
            {onReply ? (
              <Button data-testid={`${testId}-reply-open`} size="sm" onClick={onReply}>
                {t("support.reply")}
              </Button>
            ) : null}
            <Button
              data-testid={`${testId}-resolved`}
              size="sm"
              variant="outline"
              onClick={onResolve ?? onDismiss}
            >
              {t("support.resolved")}
            </Button>
          </>
        ) : null}
      </div>
    </article>
  );
}
