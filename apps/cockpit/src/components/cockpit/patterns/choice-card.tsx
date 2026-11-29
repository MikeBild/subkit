import { cn } from "@ui/lib/utils";
import { type ReactNode, useId } from "react";
import { IconTile } from "./icon-tile";

export interface ChoiceCardItem {
  icon: ReactNode;
  title: string;
  line: string;
  onSelect(): void;
  testId: string;
  selected?: boolean;
  className?: string;
  titleClassName?: string;
  lineClassName?: string;
  stacked?: boolean;
}

export function ChoiceCards({
  items,
  compact = false,
}: {
  items: readonly ChoiceCardItem[];
  compact?: boolean;
}) {
  const id = useId();
  return (
    <div
      className={cn(
        "grid",
        compact ? "gap-2 sm:grid-cols-2" : "gap-3",
        !compact && (items.length === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2"),
      )}
      data-slot="choices"
    >
      {items.map((item, index) => (
        <button
          key={item.testId}
          type="button"
          onClick={item.onSelect}
          aria-labelledby={`${id}-${index}-t`}
          aria-describedby={`${id}-${index}-d`}
          aria-pressed={item.selected === undefined ? undefined : item.selected}
          className={cn(
            "grid w-full min-w-0 content-start items-start rounded-lg border bg-background text-left transition-colors hover:border-foreground/20 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
            item.selected && "border-foreground ring-1 ring-foreground",
            item.className,
            item.stacked
              ? "grid-cols-1 gap-y-1 p-4"
              : compact
                ? "grid-cols-[28px_minmax(0,1fr)] gap-x-2 gap-y-0.5 px-3 py-2"
                : "grid-cols-[36px_minmax(0,1fr)] gap-x-3 gap-y-0.5 px-4 py-3.5 sm:grid-cols-[minmax(0,1fr)] sm:gap-y-1 sm:p-4",
          )}
          data-slot="choice-card"
          data-testid={item.testId}
        >
          <IconTile
            size={compact ? "sm" : "lg"}
            className={cn(
              "row-span-2",
              item.stacked ? "row-span-1" : !compact && "sm:row-span-1 sm:mb-2",
            )}
          >
            {item.icon}
          </IconTile>
          <span
            id={`${id}-${index}-t`}
            className={cn("text-sm leading-5 font-medium", item.titleClassName)}
          >
            {item.title}
          </span>
          <span
            id={`${id}-${index}-d`}
            className={cn("text-[13px] leading-[18px] text-muted-foreground", item.lineClassName)}
          >
            {item.line}
          </span>
        </button>
      ))}
    </div>
  );
}
