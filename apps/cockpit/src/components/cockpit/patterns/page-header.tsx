import { useRouter } from "@tanstack/react-router";
import { Skeleton } from "@ui/atoms/skeleton";
import { useArrived, useLoadingPhase } from "@ui/lib/loading-phase";
import { cn } from "@ui/lib/utils";
import { ChevronLeft } from "lucide-react";
import type { ReactNode } from "react";
import { absolute } from "@/app/links";
import { useI18n } from "@/lib/i18n-context";
import { type ActionSpec, renderAction } from "./action-button";
import { ContextHelp } from "./context-help";
import { listReturnHref, readListReturn } from "./list-return";
import { useReportPageTitle } from "./side-details";

/* The title role (Calm UI R2): 24/32 semibold. Every page title uses it, list or record. */
export const PAGE_TITLE =
  "min-w-0 max-w-full text-2xl font-semibold leading-8 tracking-tight [overflow-wrap:anywhere]";

const ACTIONS_CLASS = cn(
  "order-last mt-2 flex min-h-10 w-full flex-wrap items-center gap-2 max-sm:[&>*:not([data-size^=icon])]:flex-1",
  "@xl:order-none @xl:mt-0 @xl:w-auto @xl:flex-nowrap @xl:justify-end",
);

export function PageHeader({
  title,
  eyebrow,
  back,
  badge,
  purpose,
  action,
  secondary,
  menu,
  loading,
  loadingPurpose,
  purposeLines = 1,
  testId,
  rhythm = "compact",
}: {
  title: string;
  eyebrow?: string;
  back?: { to: string; label: string };
  badge?: ReactNode;
  purpose?: ReactNode;
  action?: ReactNode | ActionSpec;
  secondary?: ReactNode;
  menu?: ReactNode;
  loading?: boolean;
  loadingPurpose?: boolean;
  purposeLines?: 1 | 2;
  testId?: string;
  rhythm?: "compact" | "reading";
}) {
  useReportPageTitle(title);
  const phase = useLoadingPhase(Boolean(loading));
  const arrived = useArrived(phase);
  const actions = secondary || menu || action;
  const loadingRow = phase !== "content";
  const reading = rhythm === "reading";
  return (
    <header
      data-sk-slot="page-header"
      data-slot="page-header"
      data-testid={testId}
      data-header-rhythm={rhythm}
      data-loading-phase={loadingRow ? phase : undefined}
      aria-busy={loadingRow ? true : undefined}
      className={cn("@container flex flex-col", reading ? "pt-10 pb-6" : "gap-1 pt-6 pb-4")}
    >
      {back && reading ? (
        <div className="mb-6">
          <BackLink to={back.to} label={back.label} />
        </div>
      ) : back ? (
        <BackLink to={back.to} label={back.label} />
      ) : null}
      {eyebrow ? (
        <p
          data-slot="page-eyebrow"
          data-testid="page-eyebrow"
          className={cn("text-xs leading-4 font-medium text-muted-foreground", reading && "mb-2")}
        >
          {eyebrow}
        </p>
      ) : null}
      {loadingRow ? (
        <div
          className={cn(
            "flex min-h-10 flex-wrap items-center gap-x-2 gap-y-1",
            phase === "reserve" ? "[&>[data-slot=skeleton]]:invisible" : "sk-fade-in",
          )}
          data-testid="page-title-row"
          data-slot="page-title-row"
        >
          {title ? <h1 className="sr-only">{title}</h1> : null}
          <Skeleton className="h-7 w-56 max-w-[60%]" />
          <Skeleton className="h-5 w-16 rounded-full" />
          <Skeleton className="h-10 w-full sm:ml-auto sm:w-28" />
          {loadingPurpose ? (
            <span
              className={cn(
                "flex basis-full items-start pt-0.5",
                purposeLines === 2 ? "h-10" : "h-5",
              )}
              data-slot="page-purpose-loading"
            >
              <Skeleton className="h-3.5 w-2/3 max-w-xl" />
            </span>
          ) : null}
        </div>
      ) : (
        <div
          className={cn(
            "grid gap-x-4 gap-y-1 @xl:grid-cols-[minmax(0,1fr)_auto] @xl:items-center",
            arrived && "sk-fade-in",
          )}
          data-slot="page-header-grid"
        >
          <div
            className="flex min-h-10 min-w-0 flex-wrap items-center gap-2"
            data-testid="page-title-row"
            data-slot="page-title-row"
          >
            <h1 title={title} className={PAGE_TITLE}>
              {title}
            </h1>
            {badge}
          </div>
          {actions ? (
            <div data-slot="page-actions" className={ACTIONS_CLASS}>
              {secondary}
              {renderAction(action)}
              {menu}
            </div>
          ) : null}
          {purpose ? (
            <p
              data-slot="page-purpose"
              data-purpose-lines={purposeLines}
              className={cn(
                "max-w-3xl text-sm text-muted-foreground",
                "@xl:col-span-2",
                purposeLines === 2 && "line-clamp-2 min-h-10",
              )}
            >
              {purpose}
            </p>
          ) : null}
        </div>
      )}
    </header>
  );
}

export function TopPageTitle({ title }: { title: string }) {
  useReportPageTitle(title);
  return <h1 className="sr-only">{title}</h1>;
}

/* The header of a top-level list page. Same title as a record's PageHeader (Calm UI R3): the
   visible h1 with its help "?" beside it, the actions on the right, and the count line directly
   under the title row, above the page's search and filters. */
export function TopPageHeader({
  title,
  summary,
  help,
  action,
  secondary,
  menu,
  testId,
}: {
  title: string;
  summary?: ReactNode;
  help?: ReactNode;
  action?: ReactNode | ActionSpec;
  secondary?: ReactNode;
  menu?: ReactNode;
  testId?: string;
}) {
  const { t } = useI18n();
  useReportPageTitle(title);
  const actions = secondary || menu || action;
  return (
    <header
      data-sk-slot="page-header"
      data-slot="page-header"
      data-header-level="top"
      data-testid={testId}
      className="@container flex flex-col pt-6 pb-4"
    >
      <div
        className="grid gap-x-4 gap-y-1 @xl:grid-cols-[minmax(0,1fr)_auto] @xl:items-center"
        data-slot="page-header-grid"
      >
        <div
          className="flex min-h-10 min-w-0 flex-wrap items-center gap-2"
          data-testid="page-title-row"
          data-slot="page-title-row"
        >
          <h1 title={title} className={PAGE_TITLE}>
            {title}
          </h1>
          {help ? (
            <ContextHelp label={t("page.help", { page: title })} testId="page-help">
              {help}
            </ContextHelp>
          ) : null}
        </div>
        {/* Reading order: title, count line, actions. On a wide header the actions are placed
            back into the title row, so the count line still sits directly under the title. */}
        {summary ? (
          <div className="flex min-w-0 items-center gap-2 @xl:col-span-2" data-slot="page-summary">
            {summary}
          </div>
        ) : null}
        {actions ? (
          <div
            data-slot="page-actions"
            className={cn(ACTIONS_CLASS, "@xl:col-start-2 @xl:row-start-1")}
          >
            {secondary}
            {renderAction(action)}
            {menu}
          </div>
        ) : null}
      </div>
    </header>
  );
}

const BACK_CLASS =
  "relative inline-flex w-fit items-center gap-0.5 rounded-sm text-sm text-muted-foreground underline-offset-4 pointer-coarse:after:absolute pointer-coarse:after:-inset-x-2 pointer-coarse:after:-inset-y-3 hover:text-foreground hover:underline";

export function BackLink({ to, label }: { to: string; label: string }) {
  const router = useRouter();
  const href = absolute(listReturnHref(to, readListReturn(to)));
  return (
    <a
      href={href}
      data-slot="page-back"
      data-testid="detail-back"
      className={BACK_CLASS}
      onClick={(event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
          return;
        event.preventDefault();
        router.history.push(href);
      }}
    >
      <ChevronLeft aria-hidden="true" className="-ml-1 size-4" />
      {label}
    </a>
  );
}
