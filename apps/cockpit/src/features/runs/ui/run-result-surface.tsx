import type { FieldTitles } from "@catalog/catalog/record.ts";
import { StatusBadge } from "@ui/atoms/status-badge";
import type { StatusState } from "@ui/lib/status-vocabulary";
import { cn } from "@ui/lib/utils";
import { Fragment, type ReactNode, useId } from "react";
import { contextualHref } from "@/app/installation-context";
import { absolute, runHref } from "@/app/links";
import { useI18n } from "@/lib/i18n-context";
import { fullTimestamp, runStartedText } from "../model/run-result-view";
import { RunOutputView } from "./run-output-view";

export function RunMetaLine({
  state,
  startedAt,
  parts,
  timeZone,
  testId,
}: {
  state: StatusState;
  startedAt: string | null | undefined;
  parts: readonly (string | null | undefined)[];
  timeZone: string;
  testId?: string;
}) {
  const { locale } = useI18n();
  const rest = parts.filter((part): part is string => Boolean(part));
  return (
    <span
      className="inline-flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground"
      data-testid={testId}
    >
      <StatusBadge state={state} />
      {startedAt ? (
        <time dateTime={startedAt} title={fullTimestamp(locale, startedAt, timeZone)}>
          {runStartedText(locale, startedAt, timeZone)}
        </time>
      ) : null}
      {rest.map((part, index) => (
        <Fragment key={`${index}-${part}`}>
          {index > 0 || startedAt ? <span aria-hidden="true">·</span> : null}
          <span>{part}</span>
        </Fragment>
      ))}
    </span>
  );
}

export function RunResultPanel({
  title,
  line,
  children,
  testId,
  className,
}: {
  title: ReactNode;
  line?: ReactNode;
  children?: ReactNode;
  testId: string;
  className?: string;
}) {
  const heading = useId();
  return (
    <section
      aria-labelledby={heading}
      data-testid={testId}
      className={cn("flex min-w-0 flex-col gap-3 rounded-panel border bg-card p-4", className)}
    >
      <div className="flex min-w-0 flex-col gap-1">
        <p id={heading} className="truncate font-semibold" data-testid={`${testId}-title`}>
          {title}
        </p>
        {line}
      </div>
      {children}
    </section>
  );
}

export function RunLink({ executionId, testId }: { executionId: string; testId: string }) {
  const { t } = useI18n();
  return (
    <a
      className="self-start text-sm font-medium underline underline-offset-4"
      href={contextualHref(absolute(runHref(executionId)))}
      data-testid={testId}
    >
      {t("chat.liveTest.openRun")}
    </a>
  );
}

export function CompactResult({
  value,
  fieldTitles,
  testId,
}: {
  value: unknown;
  fieldTitles?: FieldTitles | undefined;
  testId: string;
}) {
  const { t } = useI18n();
  return (
    <RunOutputView
      value={value}
      label={t("runs.result.heading")}
      compact
      fieldTitles={fieldTitles}
      testId={testId}
    />
  );
}
