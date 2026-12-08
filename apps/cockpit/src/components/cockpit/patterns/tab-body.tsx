import { QuietDisclosure } from "@ui/molecules/quiet-disclosure";
import { isValidElement, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n-context";
import { SummaryLine } from "./summary-line";

export function TechnicalDetails({
  children,
  defaultOpen = false,
  more = false,
  testId = "technical-details",
}: {
  children: ReactNode;
  defaultOpen?: boolean;
  more?: boolean;
  testId?: string;
}) {
  const { t } = useI18n();
  return (
    <QuietDisclosure
      label={t(more ? "common.technicalMore" : "common.technical")}
      defaultOpen={defaultOpen}
      testId={testId}
    >
      <div className="flex flex-col gap-3" data-slot="technical-details">
        {children}
      </div>
    </QuietDisclosure>
  );
}

export function TabBody({
  summary,
  children,
  more,
  technical,
  technicalOpen = false,
  testId,
}: {
  summary?: ReactNode;
  children: ReactNode;
  more?: ReactNode;
  technical?: ReactNode;
  technicalOpen?: boolean;
  testId?: string;
}) {
  return (
    <div className="flex flex-col gap-6" data-slot="tab-body" data-testid={testId}>
      {summary === undefined || summary === null ? null : isValidElement(summary) ? (
        summary
      ) : (
        <SummaryLine text={summary} testId={testId ? `${testId}-summary` : undefined} />
      )}
      <div className="flex min-w-0 flex-col gap-6" data-slot="tab-main">
        {children}
      </div>
      {more ? (
        <div className="flex flex-col gap-6" data-slot="tab-more">
          {more}
        </div>
      ) : null}
      {technical ? (
        <TechnicalDetails
          defaultOpen={technicalOpen}
          testId={testId ? `${testId}-technical` : undefined}
        >
          {technical}
        </TechnicalDetails>
      ) : null}
    </div>
  );
}
