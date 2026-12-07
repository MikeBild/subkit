export type SortDirection = "ascending" | "descending";
export interface GridSort {
  readonly key: string;
  readonly direction: SortDirection;
}
export type GridRow = Readonly<Record<string, unknown>>;

export function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function compareCells(a: unknown, b: unknown, collator: Intl.Collator): number {
  const emptyA = a === null || a === undefined || a === "";
  const emptyB = b === null || b === undefined || b === "";
  if (emptyA || emptyB) return emptyA === emptyB ? 0 : emptyA ? 1 : -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "boolean" && typeof b === "boolean") return Number(a) - Number(b);
  return collator.compare(cellText(a), cellText(b));
}

export function gridRows(
  rows: readonly GridRow[],
  columns: readonly string[],
  query: string,
  sort: GridSort | null,
  locale = "en",
): GridRow[] {
  const needle = query.trim().toLocaleLowerCase(locale);
  const matching = needle
    ? rows.filter((row) =>
        columns.some((column) => cellText(row[column]).toLocaleLowerCase(locale).includes(needle)),
      )
    : [...rows];
  if (!sort) return matching;
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
  const sign = sort.direction === "ascending" ? 1 : -1;
  return matching
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      const order = compareCells(a.row[sort.key], b.row[sort.key], collator);
      if (order === 0) return a.index - b.index;
      const empty = (value: unknown) => value === null || value === undefined || value === "";
      return empty(a.row[sort.key]) || empty(b.row[sort.key]) ? order : order * sign;
    })
    .map(({ row }) => row);
}

export function nextSort(current: GridSort | null, key: string): GridSort | null {
  if (current?.key !== key) return { key, direction: "ascending" };
  return current.direction === "ascending" ? { key, direction: "descending" } : null;
}

export interface GridWindow {
  readonly start: number;
  readonly end: number;
  readonly before: number;
  readonly after: number;
}

export function gridWindow(
  count: number,
  scrollTop: number,
  viewport: number,
  rowHeight: number,
  overscan = 8,
): GridWindow {
  const first = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan);
  const visible = Math.ceil(viewport / rowHeight) + overscan * 2;
  const end = Math.min(count, first + visible);
  return { start: first, end, before: first * rowHeight, after: (count - end) * rowHeight };
}
