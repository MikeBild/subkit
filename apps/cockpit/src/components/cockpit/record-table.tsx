import type { DataTableColumn, InfiniteRows, ListMemory, TableGrouping } from "@ui/lib/table";
import { DataTable } from "@ui/organisms/data-table";
import type { ReactNode } from "react";
import { absolute } from "@/app/links";
import { Button, DataState } from "@/components/cockpit/patterns";
import { useI18n } from "@/lib/i18n-context";

export interface RecordTableError {
  line: string;
  cause?: unknown;
  onRetry(): void;
}

export function RecordTable<T>({
  collectionId,
  columns,
  data,
  pending = false,
  error,
  emptyLine,
  emptyAction,
  filtered = false,
  onReset,
  framed = false,
  onOpen,
  canOpen,
  rowHref,
  rowLabel,
  rowActions,
  rowActionsFit,
  linkColumn,
  toolbar,
  groupingTabs,
  grouping,
  infinite,
  total,
  getRowId,
  pickColumns,
  memory,
}: {
  collectionId: string;
  columns: readonly DataTableColumn<T>[];
  data: readonly T[];
  pending?: boolean;
  error?: RecordTableError | null;
  emptyLine?: string;
  emptyAction?: ReactNode;
  filtered?: boolean;
  onReset?: () => void;
  framed?: boolean;
  onOpen?: (row: T) => void;
  canOpen?: (row: T) => boolean;
  rowHref?: (row: T) => string | null;
  rowLabel?: (row: T) => string;
  rowActions?: (row: T, index: number) => ReactNode;
  rowActionsFit?: "menu";
  linkColumn?: string;
  toolbar?: ReactNode;
  groupingTabs?: ReactNode;
  grouping?: TableGrouping<T>;
  infinite?: InfiniteRows;
  total?: number;
  getRowId?: (row: T) => string;
  pickColumns?: boolean;
  memory?: ListMemory;
}) {
  const { t } = useI18n();
  const empty = filtered ? (
    <DataState
      state="empty"
      line={t("resource.noMatches")}
      testId={`${collectionId}-empty`}
      action={
        onReset ? (
          <Button
            variant="outline"
            size="sm"
            data-testid={`${collectionId}-reset-filters`}
            onClick={onReset}
          >
            {t("catalog.clearFilters")}
          </Button>
        ) : null
      }
    />
  ) : emptyLine ? (
    <DataState
      state="empty"
      line={emptyLine}
      testId={`${collectionId}-empty`}
      action={emptyAction}
    />
  ) : null;
  const failure = error ? (
    <DataState
      state="error"
      line={error.line}
      error={error.cause}
      testId={`${collectionId}-error`}
      action={
        <Button size="sm" data-testid={`${collectionId}-retry`} onClick={error.onRetry}>
          {t("pattern.retry")}
        </Button>
      }
    />
  ) : null;
  const table = (
    <DataTable
      collectionId={collectionId}
      columns={columns}
      data={data}
      pending={pending}
      error={failure}
      empty={empty}
      onOpen={onOpen}
      canOpen={canOpen}
      rowHref={
        rowHref
          ? (row) => {
              const href = rowHref(row);
              return href ? absolute(href) : null;
            }
          : undefined
      }
      rowLabel={rowLabel}
      rowActions={rowActions}
      rowActionsFit={rowActionsFit}
      linkColumn={linkColumn}
      toolbar={toolbar}
      groupingTabs={groupingTabs}
      grouping={grouping}
      infinite={infinite}
      total={total}
      getRowId={getRowId}
      recordsLabel={t("catalog.records")}
      pickColumns={pickColumns}
      memory={memory}
    />
  );
  if (!framed) return table;
  return (
    <div className="overflow-hidden rounded-xl border" data-action-scope="table">
      {table}
    </div>
  );
}
