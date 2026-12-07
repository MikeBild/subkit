import type { ReactNode } from "react";

export interface DataTableColumn<T> {
  readonly id: string;
  readonly header: string;
  readonly cell: (row: T, index: number) => ReactNode;
  readonly width?: string | undefined;
  readonly align?: "start" | "end" | undefined;
  readonly ownsRowLink?: boolean | undefined;
  readonly interactive?: boolean | undefined;
  readonly priority?: "high" | "low" | undefined;
  readonly cardLabel?: boolean | undefined;
}

export interface TableGrouping<T> {
  getKey(row: T): string;
  label?(key: string): string;
}

export interface InfiniteRows {
  fetchNextPage(): unknown;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
}

export interface ListMemoryEntry {
  openedId: string | null;
  scrollTop: number;
}

export interface ListMemory {
  read(): ListMemoryEntry | null;
  settle(): void;
  remember(entry: ListMemoryEntry): void;
}

export function priorityClass(priority: DataTableColumn<unknown>["priority"]): string | undefined {
  return priority === "low" ? "hidden @4xl:table-cell" : undefined;
}

export function orderGroupedRows<T>(rows: readonly T[], getKey: (row: T) => string): T[] {
  const keyed = rows.map((row, position) => ({ row, position, key: getKey(row) }));
  keyed.sort((left, right) => left.key.localeCompare(right.key) || left.position - right.position);
  return keyed.map((entry) => entry.row);
}

export function rowLinkColumn(
  visible: readonly {
    id: string;
    interactive?: boolean | undefined;
    ownsRowLink?: boolean | undefined;
  }[],
  preferred?: string,
): string | undefined {
  const chosen = visible.find((column) => column.id === (preferred ?? visible[0]?.id));
  if (chosen && (!chosen.interactive || chosen.ownsRowLink)) return chosen.id;
  return visible.find((column) => !column.interactive)?.id;
}

export function actionColumnRem(actions: boolean | "menu"): number {
  return actions === "menu" ? 4.5 : actions ? 14 : 0;
}

export function tableColumnWidths(
  widths: readonly (string | undefined)[],
  controls: { actions: boolean | "menu" },
): string[] {
  const specified = widths.map((width) => {
    const match = width?.match(/w-\[(\d+(?:\.\d+)?)%\]/);
    return match ? Number(match[1]) : undefined;
  });
  const known = specified.filter((weight): weight is number => weight !== undefined);
  const fallback = known.length ? known.reduce((sum, weight) => sum + weight, 0) / known.length : 1;
  const weights = specified.map((weight) => weight ?? fallback);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const reservedRem = actionColumnRem(controls.actions);
  return weights.map((weight) => {
    const share = weight / total;
    return `calc(${(share * 100).toFixed(4)}cqw - ${(share * reservedRem).toFixed(4)}rem)`;
  });
}

const INTERACTIVE =
  'a, button, input, select, textarea, label, summary, [role="menuitem"], [role="checkbox"], [role="combobox"]';

function isElement(target: EventTarget | null): target is Element {
  return target !== null && typeof (target as Partial<Element>).closest === "function";
}

export function opensRow(event: { target: EventTarget | null; currentTarget: Element }): boolean {
  const { target, currentTarget } = event;
  if (!isElement(target) || !currentTarget.contains(target)) return false;
  const control = target.closest(INTERACTIVE);
  return control === null || !currentTarget.contains(control);
}
