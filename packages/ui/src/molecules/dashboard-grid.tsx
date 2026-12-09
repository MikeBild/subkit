import { cn } from "@ui/lib/utils";
import type { ReactNode } from "react";

export type DashboardSpan = 1 | 2 | "full";

export interface DashboardTile {
  id: string;
  span?: DashboardSpan | undefined;
  bare?: boolean | undefined;
  content: ReactNode;
}

const SPAN = {
  1: "",
  2: "@xl:col-span-2",
  full: "col-span-full",
} as const satisfies Record<DashboardSpan, string>;

export function DashboardGrid({
  tiles,
  title,
  className,
}: {
  tiles: readonly DashboardTile[];
  title?: string | undefined;
  className?: string | undefined;
}) {
  return (
    <section
      aria-label={title}
      data-slot="dashboard-grid"
      className={cn("@container flex min-w-0 flex-col gap-3", className)}
    >
      {title ? <h3 className="text-base font-semibold">{title}</h3> : null}
      <div className="grid min-w-0 grid-cols-1 gap-3 @xl:grid-cols-2 @5xl:grid-cols-3">
        {tiles.map((tile) => (
          <div
            key={tile.id}
            data-slot="dashboard-tile"
            className={cn(
              "min-w-0",
              !tile.bare && "rounded-panel border bg-card p-4",
              SPAN[tile.span ?? 1],
            )}
          >
            {tile.content}
          </div>
        ))}
      </div>
    </section>
  );
}
