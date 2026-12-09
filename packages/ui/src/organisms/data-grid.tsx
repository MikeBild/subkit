import { type GridRow, type GridSort, gridRows, gridWindow, nextSort } from "@ui/lib/grid";
import { useI18n } from "@ui/lib/ui-context";
import { cn } from "@ui/lib/utils";
import { SearchInput } from "@ui/molecules/search-input";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { type ReactNode, useDeferredValue, useMemo, useState } from "react";

export interface DataGridColumn {
  readonly key: string;
  readonly label: string;
  readonly align?: "left" | "center" | "right" | undefined;
}

const ALIGN = { left: "text-left", center: "text-center", right: "text-right" } as const;
const ROW_HEIGHT = 36;

function SortIcon({ sort, column }: { sort: GridSort | null; column: string }) {
  if (sort?.key !== column) return <ArrowUpDown aria-hidden className="size-3 opacity-50" />;
  return sort.direction === "ascending" ? (
    <ArrowUp aria-hidden className="size-3" />
  ) : (
    <ArrowDown aria-hidden className="size-3" />
  );
}

export function DataGrid({
  columns,
  rows,
  label,
  caption,
  renderCell,
  filterable = rows.length > 5,
  virtualizeAbove = 100,
  maxHeight = 384,
  className,
}: {
  columns: readonly DataGridColumn[];
  rows: readonly GridRow[];
  label: string;
  caption?: string | undefined;
  renderCell?: ((value: unknown, column: DataGridColumn, row: GridRow) => ReactNode) | undefined;
  filterable?: boolean;
  virtualizeAbove?: number;
  maxHeight?: number;
  className?: string | undefined;
}) {
  const { t, lang } = useI18n();
  const labels = t.catalog.result;
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<GridSort | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const deferred = useDeferredValue(query);
  const keys = useMemo(() => columns.map((column) => column.key), [columns]);
  const shown = useMemo(
    () => gridRows(rows, keys, deferred, sort, lang),
    [rows, keys, deferred, sort, lang],
  );
  const virtual = shown.length > virtualizeAbove;
  const slice = virtual
    ? gridWindow(shown.length, scrollTop, maxHeight, ROW_HEIGHT)
    : { start: 0, end: shown.length, before: 0, after: 0 };
  const visible = shown.slice(slice.start, slice.end);
  const width = columns.length;
  return (
    <div data-slot="data-grid" className={cn("flex min-w-0 flex-col gap-2", className)}>
      {filterable ? (
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <SearchInput
            value={query}
            onChange={setQuery}
            label={labels.filter}
            className="w-full max-w-64"
          />
          <span className="text-xs text-muted-foreground tabular-nums" aria-live="polite">
            {labels.rows(shown.length, rows.length)}
          </span>
        </div>
      ) : null}
      <section
        aria-label={label}
        onScroll={virtual ? (event) => setScrollTop(event.currentTarget.scrollTop) : undefined}
        className="min-w-0 overflow-auto rounded-md border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        style={{ maxHeight }}
      >
        <table
          className="w-full caption-bottom border-collapse text-sm"
          style={{ minWidth: `${Math.min(columns.length, 12) * 7}rem` }}
          aria-rowcount={shown.length + 1}
        >
          {caption ? (
            <caption className="py-2 text-xs text-muted-foreground">{caption}</caption>
          ) : null}
          <thead className="sticky top-0 z-10 bg-card shadow-[inset_0_-1px_0_var(--color-border)]">
            <tr aria-rowindex={1}>
              {columns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  aria-sort={sort?.key === column.key ? sort.direction : "none"}
                  className={cn(
                    "h-9 px-3 font-medium text-muted-foreground",
                    ALIGN[column.align ?? "left"],
                  )}
                >
                  <button
                    type="button"
                    onClick={() => setSort(nextSort(sort, column.key))}
                    aria-label={labels.sortBy(column.label)}
                    className="inline-flex max-w-full items-center gap-1 rounded-sm hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="truncate">{column.label}</span>
                    <SortIcon sort={sort} column={column.key} />
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {slice.before > 0 ? (
              <tr aria-hidden style={{ height: slice.before }}>
                <td colSpan={width} />
              </tr>
            ) : null}
            {visible.length === 0 ? (
              <tr>
                <td colSpan={width} className="px-3 py-3 text-muted-foreground">
                  {rows.length === 0 ? t.catalog.empty : labels.noMatch}
                </td>
              </tr>
            ) : (
              visible.map((row, offset) => {
                const index = slice.start + offset;
                return (
                  <tr
                    key={index}
                    aria-rowindex={index + 2}
                    className="border-b last:border-0 hover:bg-muted/50"
                    style={{ height: ROW_HEIGHT }}
                  >
                    {columns.map((column) => (
                      <td
                        key={column.key}
                        className={cn(
                          "max-w-80 truncate px-3 align-middle",
                          ALIGN[column.align ?? "left"],
                        )}
                      >
                        {renderCell
                          ? renderCell(row[column.key], column, row)
                          : String(row[column.key] ?? "")}
                      </td>
                    ))}
                  </tr>
                );
              })
            )}
            {slice.after > 0 ? (
              <tr aria-hidden style={{ height: slice.after }}>
                <td colSpan={width} />
              </tr>
            ) : null}
          </tbody>
        </table>
      </section>
    </div>
  );
}
