import { cn } from "@ui/lib/utils";
import { ChevronRight } from "lucide-react";

export interface NeedsItem {
  id: string;
  title: string;
  reason: string;
  onOpen(): void;
}

export function NeedsStrip({
  label,
  items,
  className,
}: {
  label: string;
  items: readonly NeedsItem[];
  className?: string | undefined;
}) {
  if (items.length === 0) return null;
  return (
    <section
      aria-label={label}
      data-slot="needs-strip"
      className={cn(
        "flex flex-col gap-2 rounded-panel border border-role-trigger-line bg-role-trigger p-3",
        className,
      )}
    >
      <h2 className="text-xs font-semibold text-role-trigger-ink">{label}</h2>
      <ul className="flex flex-col gap-1">
        {items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              onClick={item.onOpen}
              className="flex w-full min-w-0 items-center gap-2 rounded-control px-2 py-1.5 text-left text-sm hover:bg-background/60"
            >
              <span className="truncate font-medium text-foreground">{item.title}</span>
              <span className="truncate text-xs text-role-trigger-ink">{item.reason}</span>
              <ChevronRight aria-hidden className="ml-auto size-4 shrink-0 text-role-trigger-ink" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
