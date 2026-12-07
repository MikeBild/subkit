import { PAGE_FRAME } from "@ui/lib/page-frame";
import type { ReactNode } from "react";

export function CollectionPage({
  title,
  count,
  primary,
  toolbar,
  children,
}: {
  title: string;
  count?: number | undefined;
  primary?: ReactNode;
  toolbar?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div data-slot="collection-page" className={PAGE_FRAME}>
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold leading-8 tracking-tight">
          {title}
          {count !== undefined ? (
            <span className="ml-2 text-base font-normal tabular-nums text-muted-foreground">
              {count}
            </span>
          ) : null}
        </h1>
        <div className="ml-auto flex flex-wrap items-center gap-2">{primary}</div>
      </header>
      {toolbar ? (
        <div data-slot="collection-page-toolbar" className="flex flex-wrap items-center gap-2">
          {toolbar}
        </div>
      ) : null}
      {children}
    </div>
  );
}
