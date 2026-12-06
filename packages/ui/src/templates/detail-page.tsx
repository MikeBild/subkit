import { Button } from "@ui/atoms/button";
import { PAGE_FRAME } from "@ui/lib/page-frame";
import { useI18n } from "@ui/lib/ui-context";
import { cn } from "@ui/lib/utils";
import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";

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
  const { t } = useI18n();
  return (
    <div data-slot="detail-page" className={PAGE_FRAME}>
      {onBack ? (
        <Button type="button" variant="ghost" size="sm" className="self-start" onClick={onBack}>
          <ArrowLeft aria-hidden />
          {backLabel ?? t.shell.back}
        </Button>
      ) : null}
      <header className="flex flex-wrap items-center gap-3">
        {lead}
        <div className="flex min-w-0 flex-col">
          <h1
            className="line-clamp-2 break-words text-2xl font-semibold leading-8 tracking-tight"
            title={title}
          >
            {title}
          </h1>
          {meta ? <div className="text-xs text-muted-foreground">{meta}</div> : null}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>
      </header>
      <div className={cn("grid min-w-0 gap-5", aside && "lg:grid-cols-[1fr_20rem]")}>
        <div className="flex min-w-0 flex-col gap-5">{children}</div>
        {aside ? <aside className="flex min-w-0 flex-col gap-5">{aside}</aside> : null}
      </div>
    </div>
  );
}
