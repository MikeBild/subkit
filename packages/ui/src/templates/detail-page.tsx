import { Button } from "@ui/atoms/button";
import { Skeleton } from "@ui/atoms/skeleton";
import { PAGE_FRAME } from "@ui/lib/page-frame";
import { useI18n } from "@ui/lib/ui-context";
import { cn } from "@ui/lib/utils";
import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";

const HEADER = "flex flex-wrap items-center gap-3";
const HEADING = "flex min-w-0 flex-col";
const ACTIONS = "ml-auto flex flex-wrap items-center gap-2";
const BODY = "grid min-w-0 gap-5";
const BODY_WITH_ASIDE = "lg:grid-cols-[1fr_20rem]";
const COLUMN = "flex min-w-0 flex-col gap-5";
const ASIDE_PANEL = "flex w-full flex-col rounded-panel border bg-background";
const ASIDE_HEADER = "flex items-center gap-2 border-b px-4 py-3";
const ASIDE_SECTIONS = "flex flex-col gap-5 p-4";

function BackButton({ onBack, backLabel }: { onBack: () => void; backLabel?: string | undefined }) {
  const { t } = useI18n();
  return (
    <Button type="button" variant="ghost" size="sm" className="self-start" onClick={onBack}>
      <ArrowLeft aria-hidden />
      {backLabel ?? t.shell.back}
    </Button>
  );
}

export function DetailPage({
  title,
  lead,
  meta,
  actions,
  onBack,
  backLabel,
  aside,
  children,
}: {
  title: string;
  lead?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  onBack?: (() => void) | undefined;
  backLabel?: string | undefined;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div data-slot="detail-page" className={PAGE_FRAME}>
      {onBack ? <BackButton onBack={onBack} backLabel={backLabel} /> : null}
      <header className={HEADER}>
        {lead}
        <div className={HEADING}>
          <h1
            className="line-clamp-2 break-words text-2xl font-semibold leading-8 tracking-tight"
            title={title}
          >
            {title}
          </h1>
          {meta ? <div className="text-xs text-muted-foreground">{meta}</div> : null}
        </div>
        <div className={ACTIONS}>{actions}</div>
      </header>
      <div className={cn(BODY, aside && BODY_WITH_ASIDE)}>
        <div className={COLUMN}>{children}</div>
        {aside ? <aside className={COLUMN}>{aside}</aside> : null}
      </div>
    </div>
  );
}

export function DetailAsideSkeleton({ sections = 4 }: { sections?: number }) {
  return (
    <div data-slot="detail-aside-skeleton" className={ASIDE_PANEL}>
      <div className={ASIDE_HEADER}>
        <Skeleton className="h-6 w-24" />
      </div>
      <div className={ASIDE_SECTIONS}>
        {Array.from({ length: sections }, (_, index) => (
          <div key={index} className="flex flex-col gap-2">
            <Skeleton className="h-4 w-20" />
            <Skeleton className={cn("h-5", index % 2 ? "w-1/2" : "w-3/4")} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function DetailPageSkeleton({
  label,
  onBack,
  backLabel,
  meta = true,
  actions = 1,
  aside,
  testId,
  children,
}: {
  label: string;
  onBack?: (() => void) | undefined;
  backLabel?: string | undefined;
  meta?: boolean;
  actions?: number;
  aside?: ReactNode;
  testId?: string | undefined;
  children?: ReactNode;
}) {
  return (
    <div
      data-slot="detail-page-skeleton"
      data-testid={testId}
      role="status"
      aria-busy="true"
      className={PAGE_FRAME}
    >
      <span className="sr-only">{label}</span>
      {onBack ? <BackButton onBack={onBack} backLabel={backLabel} /> : null}
      <div aria-hidden className={HEADER}>
        <div className={cn(HEADING, "gap-1")}>
          <Skeleton className="h-8 w-64 max-w-full" />
          {meta ? <Skeleton className="h-4 w-80 max-w-full" /> : null}
        </div>
        {actions > 0 ? (
          <div className={ACTIONS}>
            {Array.from({ length: actions }, (_, index) => (
              <Skeleton key={index} className="h-10 w-24 rounded-control" />
            ))}
          </div>
        ) : null}
      </div>
      <div aria-hidden className={cn(BODY, aside && BODY_WITH_ASIDE)}>
        <div className={COLUMN}>{children}</div>
        {aside ? <div className={COLUMN}>{aside}</div> : null}
      </div>
    </div>
  );
}
