import type { FieldTitles } from "@catalog/catalog/record.ts";
import type { components } from "@cli-core/engine-api/openapi";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@ui/atoms/collapsible";
import { IconTile } from "@ui/atoms/icon-tile";
import type { StepRole } from "@ui/lib/flow-vocabulary";
import { cn } from "@ui/lib/utils";
import { ChevronRight } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { SectionHeading } from "@/components/cockpit/patterns";
import type { TranslationKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import { stepWasHeld } from "../model/run-outcome";
import { ROLE_KEYS, stepEnd } from "../model/run-result-view";
import { formatRunDuration, stepConnectorId } from "../model/runs-model";
import { RunOutputView } from "./run-output-view";

type ExecutionStep = components["schemas"]["ExecutionStep"];

export type StepKindOf = (step: ExecutionStep) => TranslationKey;
export type StepRoleOf = (step: ExecutionStep) => StepRole;

export function RunResultSection({
  report,
  output,
  outputLabel,
  contract,
  empty,
  fieldTitles,
  executionId,
}: {
  report: { text: string; truncated: boolean } | null;
  output: string | null;
  outputLabel: string;
  contract: ReactNode;
  empty: string;
  fieldTitles?: FieldTitles | undefined;
  executionId?: string | undefined;
}) {
  const { t } = useI18n();
  const heading = useId();
  const filled = Boolean(report || output);
  return (
    <section
      {...(filled ? { "aria-label": t("runs.result.heading") } : { "aria-labelledby": heading })}
      className="flex min-w-0 flex-col gap-6 rounded-panel border bg-card p-4 @lg:p-6"
      data-testid="run-detail-result"
    >
      {contract ? (
        <p className="text-sm text-warning-ink" data-testid="run-detail-outcome">
          {contract}
        </p>
      ) : null}
      {report ? (
        <RunOutputView
          value={{ mime: "text/markdown", data: report.text, truncated: report.truncated }}
          label={t("runs.result.heading")}
          heading="h2"
          testId="run-detail-report"
        />
      ) : null}
      {output ? (
        <RunOutputView
          value={output}
          label={report ? t("runs.result.data") : outputLabel}
          heading="h2"
          fieldTitles={fieldTitles}
          executionId={executionId}
          testId="run-detail-output-view"
        />
      ) : null}
      {filled ? null : (
        <div className="flex flex-col gap-2">
          <SectionHeading id={heading}>{t("runs.result.heading")}</SectionHeading>
          <p className="text-sm text-muted-foreground" data-testid="run-detail-result-empty">
            {empty}
          </p>
        </div>
      )}
    </section>
  );
}

export function RunStepsDisclosure({
  summary,
  defaultOpen,
  children,
}: {
  summary: string;
  defaultOpen: boolean;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="rounded-panel border bg-card"
      data-testid="run-detail-steps"
    >
      <SectionHeading>
        <CollapsibleTrigger
          className="group/steps flex min-h-14 w-full items-center gap-3 rounded-panel px-4 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          data-testid="run-detail-steps-toggle"
        >
          <ChevronRight
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]/steps:rotate-90"
          />
          <span>{t("runs.flow.heading")}</span>
          <span
            className="min-w-0 truncate text-sm font-normal text-muted-foreground"
            data-testid="run-detail-steps-summary"
          >
            {summary}
          </span>
        </CollapsibleTrigger>
      </SectionHeading>
      <CollapsibleContent className="sk-collapsible overflow-hidden">
        <div className="flex flex-col gap-3 px-4 pb-3">{children}</div>
      </CollapsibleContent>
    </Collapsible>
  );
}

export function RunStepChain({
  steps,
  connectorNames,
  kindOf,
  roleOf,
  onOpen,
}: {
  steps: readonly ExecutionStep[];
  connectorNames: ReadonlyMap<string, string>;
  kindOf: StepKindOf;
  roleOf: StepRoleOf;
  onOpen(index: number): void;
}) {
  const { t, locale } = useI18n();
  if (steps.length === 0)
    return <p className="text-sm text-muted-foreground">{t("runs.detail.noSteps")}</p>;
  return (
    <ol className="flex flex-col" data-testid="run-detail-step-chain">
      {steps.map((item, index) => {
        const connector = stepConnectorId(item);
        const role = roleOf(item);
        const end = stepEnd({ ...item, held: stepWasHeld(item) });
        return (
          <li key={item.id} className="border-t first:border-t-0">
            <button
              type="button"
              onClick={() => onOpen(index)}
              className="flex w-full items-center gap-3 rounded-md py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&:hover_[data-slot=step-title]]:underline"
              data-testid={`run-detail-step-${index}`}
              data-done={end?.kind === "duration" ? "true" : "false"}
            >
              <IconTile token={role} className="text-xs font-semibold tabular-nums">
                {index + 1}
              </IconTile>
              <span className="flex min-w-0 flex-1 flex-col">
                <span
                  className="truncate text-sm font-medium underline-offset-4"
                  data-slot="step-title"
                >
                  {[t(kindOf(item)), connector ? (connectorNames.get(connector) ?? null) : null]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                <span className="text-xs text-muted-foreground">{t(ROLE_KEYS[role])}</span>
              </span>
              {end ? (
                <span
                  className={cn(
                    "shrink-0 text-xs tabular-nums",
                    end.kind === "word" && end.tone === "error"
                      ? "font-semibold text-destructive-ink"
                      : "text-muted-foreground",
                  )}
                >
                  {end.kind === "duration" ? formatRunDuration(locale, end.ms) : t(end.key)}
                </span>
              ) : null}
              <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            </button>
          </li>
        );
      })}
    </ol>
  );
}
