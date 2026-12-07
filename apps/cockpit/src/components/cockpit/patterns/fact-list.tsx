import { Skeleton } from "@ui/atoms/skeleton";
import { useLoadingPhase } from "@ui/lib/loading-phase";
import { cn } from "@ui/lib/utils";
import type { ReactNode } from "react";
import { ContextHelp } from "./context-help";

export interface Fact {
  label: ReactNode;
  value: ReactNode;
  help?: ReactNode;
  testId?: string;
}

const LINE = "flex flex-wrap items-center gap-x-3.5 gap-y-1 text-sm [&>div>dt]:min-w-[7.5rem]";
const BOX = "@container/facts overflow-hidden rounded-lg border text-sm";
const ROW =
  "grid min-w-0 gap-0.5 border-t px-3.5 py-2.5 first:border-t-0 @md/facts:grid-cols-[minmax(6rem,10rem)_minmax(0,1fr)] @md/facts:gap-x-4";

const STACKED = "space-y-3";

export function FactListSkeleton({
  rows = 4,
  layout = "default",
}: {
  rows?: number;
  layout?: "default" | "stacked";
}) {
  const stacked = layout === "stacked";
  const single = !stacked && rows === 1;
  return (
    <div
      aria-hidden
      data-slot="fact-list-skeleton"
      data-shape={stacked ? "stacked" : single ? "line" : "box"}
      className={stacked ? STACKED : single ? LINE : BOX}
    >
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className={stacked ? undefined : single ? "contents" : ROW}>
          <span className={cn("flex items-center", stacked ? "h-4" : "h-5 min-w-[7.5rem]")}>
            <Skeleton className={stacked ? "h-3 w-20" : "h-3.5 w-24"} />
          </span>
          <span className={cn("flex h-5 items-center", stacked && "mt-1")}>
            <Skeleton className={cn("h-3.5", index % 2 ? "w-1/3" : "w-1/2")} />
          </span>
        </div>
      ))}
    </div>
  );
}

export function FactList({
  items,
  loading,
  testId,
  layout = "default",
}: {
  items: readonly Fact[];
  loading?: boolean | number;
  testId?: string;
  layout?: "default" | "stacked";
}) {
  const phase = useLoadingPhase(loading !== undefined && loading !== false);
  if (phase !== "content") {
    const rows = typeof loading === "number" ? loading : items.length || 4;
    return (
      <div
        data-slot="fact-list"
        data-testid={testId}
        data-loading-phase={phase}
        role="status"
        aria-busy="true"
        className={phase === "reserve" ? "invisible" : "sk-fade-in"}
      >
        <FactListSkeleton rows={rows} layout={layout} />
      </div>
    );
  }
  const stacked = layout === "stacked";
  const single = items.length === 1;
  return (
    <dl
      data-slot="fact-list"
      data-testid={testId}
      data-shape={stacked ? "stacked" : single ? "line" : "box"}
      className={stacked ? STACKED : single ? LINE : BOX}
    >
      {items.map((item, index) => (
        <div
          key={item.testId ?? index}
          className={stacked ? undefined : single ? "contents" : ROW}
          data-testid={item.testId}
        >
          <dt className={cn("flex items-center gap-1 text-muted-foreground", stacked && "text-xs")}>
            {item.label}
            {item.help ? (
              <span className="-my-1.5 inline-flex">
                <ContextHelp
                  label={typeof item.label === "string" ? item.label : `${index}`}
                  testId={`${item.testId ?? `${testId ?? "fact"}-${index}`}-help`}
                >
                  {item.help}
                </ContextHelp>
              </span>
            ) : null}
          </dt>
          <dd
            className={cn(
              stacked
                ? "mt-1 min-w-0 break-words"
                : single
                  ? "min-w-0 break-words"
                  : "min-w-0 font-medium break-words",
            )}
          >
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
