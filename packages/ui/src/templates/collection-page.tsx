import type { ReactNode } from "react";

export function CollectionPage({
  title,
  count,
  primary,
  children,
}: {
  title: string;
  count?: number | undefined;
  primary?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      data-slot="collection-page"
      className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-6 py-6"
    >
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
      {children}
    </div>
  );
}
