import { Button } from "@ui/atoms/button";
import { Skeleton } from "@ui/atoms/skeleton";
import { useRowMotion } from "@ui/hooks/use-row-motion";
import { activeScroller } from "@ui/lib/infinite-scroll";
import { useArrived, useLoadingPhase } from "@ui/lib/loading-phase";
import {
  actionColumnRem,
  type DataTableColumn,
  type InfiniteRows,
  type ListMemory,
  opensRow,
  orderGroupedRows,
  priorityClass,
  rowLinkColumn,
  type TableGrouping,
  tableColumnWidths,
} from "@ui/lib/table";
import { useI18n } from "@ui/lib/ui-context";
import { cn } from "@ui/lib/utils";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@ui/molecules/dropdown-menu";
import { InfiniteSentinel } from "@ui/molecules/infinite-sentinel";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@ui/molecules/table";
import { FilterBar, FilterBarLayoutContext } from "@ui/organisms/filter-bar";
import { Columns3 } from "lucide-react";
import {
  Children,
  createContext,
  Fragment,
  isValidElement,
  type MouseEvent,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

const MOBILE_CARD_FACTS = 2;
const SKELETON_ROWS = 3;
const MOBILE_LIST = "grid divide-y rounded-lg border";
const MOBILE_CARD = "grid min-w-0 gap-x-2.5 gap-y-0.5 px-3 py-2.5 text-sm";
const RESTORE_FRAMES = 30;
const RETURNED_ROW_MS = 2_000;
const SKELETON_WIDTHS = ["w-3/4", "w-1/2", "w-2/3", "w-1/3", "w-2/5"] as const;

function listScroller(surface: HTMLElement): HTMLElement | null {
  const boxes: HTMLElement[] = [...surface.querySelectorAll<HTMLElement>("[data-list-scroller]")];
  for (let box = surface.parentElement; box; box = box.parentElement) boxes.push(box);
  return (
    activeScroller(
      boxes.map((element) => ({
        element,
        scrollHeight: element.scrollHeight,
        clientHeight: element.clientHeight,
        scrollTop: element.scrollTop,
        overflowY: getComputedStyle(element).overflowY,
      })),
    )?.element ?? null
  );
}

function findFilterBar(node: ReactNode): ReactNode | null {
  let found: ReactNode | null = null;
  Children.forEach(node, (child) => {
    if (found || !isValidElement(child)) return;
    if (child.type === FilterBar) {
      found = child;
      return;
    }
    if (child.type === Fragment)
      found = findFilterBar((child.props as { children?: ReactNode }).children);
  });
  return found;
}

function isPlainClick(event: MouseEvent): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

interface RowLinkTarget {
  href: string | null;
  onOpen: () => void;
  testId: string;
  label?: string | undefined;
}

const RowLinkContext = createContext<RowLinkTarget | null>(null);

export function RowName({ children }: { children: ReactNode }) {
  const target = useContext(RowLinkContext);
  return target ? <RowLink {...target}>{children}</RowLink> : children;
}

function RowLink({
  href,
  onOpen,
  testId,
  label,
  children,
}: RowLinkTarget & { children: ReactNode }) {
  const className =
    "block w-full min-w-0 rounded-sm text-left font-medium underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  if (href)
    return (
      <a
        href={href}
        className={className}
        data-testid={testId}
        aria-label={label}
        onClick={(event) => {
          if (!isPlainClick(event)) return;
          event.preventDefault();
          onOpen();
        }}
      >
        {children}
      </a>
    );
  return (
    <button
      type="button"
      className={className}
      data-testid={testId}
      aria-label={label}
      onClick={onOpen}
    >
      {children}
    </button>
  );
}

function LinkedCell({
  owns,
  target,
  children,
}: {
  owns: boolean;
  target: RowLinkTarget;
  children: ReactNode;
}) {
  return owns ? (
    <RowLinkContext.Provider value={target}>{children}</RowLinkContext.Provider>
  ) : (
    <RowLink {...target}>{children}</RowLink>
  );
}

function GroupHeading({ label }: { label: string }) {
  return (
    <span className="flex min-h-7 min-w-0 items-center gap-2">
      <span className="min-w-0 truncate text-xs font-semibold text-foreground">{label}</span>
    </span>
  );
}

function useListMemory<T>(
  memory: ListMemory | undefined,
  data: readonly T[],
  getRowId: ((row: T) => string) | undefined,
  pending: boolean,
) {
  const surface = useRef<HTMLDivElement>(null);
  const [returnedId, setReturnedId] = useState<string | null>(null);
  useEffect(() => {
    if (!memory || !getRowId || pending) return;
    const entry = memory.read();
    if (!entry?.openedId || !data.some((row) => getRowId(row) === entry.openedId)) return;
    memory.settle();
    setReturnedId(entry.openedId);
    let frame = 0;
    let tries = 0;
    const restore = () => {
      const root = surface.current ? listScroller(surface.current) : null;
      if (root) root.scrollTop = entry.scrollTop;
      if ((!root || root.scrollTop < entry.scrollTop - 1) && ++tries < RESTORE_FRAMES)
        frame = requestAnimationFrame(restore);
    };
    restore();
    return () => cancelAnimationFrame(frame);
  }, [memory, data, getRowId, pending]);
  useEffect(() => {
    if (!returnedId) return;
    const timer = setTimeout(() => setReturnedId(null), RETURNED_ROW_MS);
    return () => clearTimeout(timer);
  }, [returnedId]);
  const remember = (row: T) => {
    if (!memory) return;
    const root = surface.current ? listScroller(surface.current) : null;
    memory.remember({ scrollTop: root?.scrollTop ?? 0, openedId: getRowId ? getRowId(row) : null });
  };
  const returned = (row: T) => returnedId !== null && getRowId?.(row) === returnedId;
  return { surface, remember, returned };
}

export function DataTable<T>({
  columns,
  data,
  collectionId = "data-table",
  getRowId,
  onOpen,
  canOpen,
  rowHref,
  rowLabel,
  linkColumn,
  toolbar,
  groupingTabs,
  grouping,
  rowActions,
  rowActionsFit,
  pending = false,
  error,
  empty,
  infinite,
  total,
  recordsLabel,
  pickColumns = false,
  memory,
}: {
  columns: readonly DataTableColumn<T>[];
  data: readonly T[];
  collectionId?: string | undefined;
  getRowId?: ((row: T) => string) | undefined;
  onOpen?: ((row: T) => void) | undefined;
  canOpen?: ((row: T) => boolean) | undefined;
  rowHref?: ((row: T) => string | null) | undefined;
  rowLabel?: ((row: T) => string) | undefined;
  linkColumn?: string | undefined;
  toolbar?: ReactNode;
  groupingTabs?: ReactNode;
  grouping?: TableGrouping<T> | undefined;
  rowActions?: ((row: T, index: number) => ReactNode) | undefined;
  rowActionsFit?: "menu" | undefined;
  pending?: boolean | undefined;
  error?: ReactNode;
  empty: ReactNode;
  infinite?: InfiniteRows | undefined;
  total?: number | undefined;
  recordsLabel?: string | undefined;
  pickColumns?: boolean | undefined;
  memory?: ListMemory | undefined;
}) {
  const { t } = useI18n();
  const ordered = useMemo(
    () => (grouping ? orderGroupedRows(data, grouping.getKey) : [...data]),
    [data, grouping],
  );
  const phase = useLoadingPhase(pending);
  const arrivedContent = useArrived(phase);
  const failed = Boolean(error);
  const motion = useRowMotion(ordered, getRowId, !pending && !failed);
  const rows = motion.display;
  const { surface, remember, returned } = useListMemory(memory, data, getRowId, pending);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const visible = columns.filter((column) => !hidden.has(column.id));
  const showColumnPicker = pickColumns && columns.length > 1;
  const hasActionColumn = Boolean(rowActions);
  const widths = tableColumnWidths(
    visible.map((column) => column.width),
    { actions: hasActionColumn && (rowActionsFit ?? true) },
  );
  const actionWidth = `${actionColumnRem(rowActionsFit ?? true)}rem`;
  const bodySpan = visible.length + (hasActionColumn ? 1 : 0);
  const linkColumnId = rowLinkColumn(visible, linkColumn ?? visible[0]?.id);
  const rowClass = (row: T, leaving: boolean) =>
    leaving
      ? "sk-row-leave pointer-events-none"
      : cn(
          getRowId && motion.arrived.has(getRowId(row)) && "sk-row-new",
          returned(row) && "sk-row-returned",
        );
  const openFor = (row: T, leaving: boolean) =>
    onOpen && !leaving && (canOpen?.(row) ?? true)
      ? () => {
          remember(row);
          onOpen(row);
        }
      : null;
  const headingAt = (index: number) => {
    const entry = rows[index];
    if (!grouping || !entry || entry.leaving) return null;
    const key = grouping.getKey(entry.row);
    const before = rows[index - 1];
    return index === 0 || !before || grouping.getKey(before.row) !== key
      ? (grouping.label?.(key) ?? key)
      : null;
  };
  const linkTarget = (row: T, open: () => void, testId: string): RowLinkTarget => ({
    href: rowHref?.(row) ?? null,
    onOpen: open,
    testId,
    label: rowLabel?.(row),
  });
  const showSkeleton = phase !== "content";
  const isEmpty = !showSkeleton && !failed && rows.length === 0;
  const stateOnly = !showSkeleton && (failed || isEmpty);
  const stateBlock = pending ? null : failed ? error : empty;
  const filterPanel = findFilterBar(toolbar);
  const cards = "@xl:hidden";
  const resultCount = (
    <span
      className="sr-only"
      aria-live="polite"
      data-sk-slot="collection-meta"
      data-testid={`${collectionId}-count`}
    >
      {showSkeleton ? "" : `${recordsLabel ?? t.table.results}: ${total ?? data.length}`}
    </span>
  );
  return (
    <div
      ref={surface}
      className={cn(
        "@container flex min-h-0 min-w-0 flex-1 flex-col",
        filterPanel &&
          "min-[1600px]:grid min-[1600px]:grid-cols-[280px_minmax(0,1fr)] min-[1600px]:grid-rows-[minmax(0,1fr)] min-[1920px]:grid-cols-[320px_minmax(0,1fr)]",
      )}
      data-testid={collectionId}
      data-slot="data-table"
      data-sk-slot="list-surface"
      data-sk-collection-id={collectionId}
      data-sk-state={pending ? "loading" : failed ? "error" : isEmpty ? "empty" : "ready"}
      aria-busy={pending ? true : undefined}
    >
      {filterPanel ? (
        <aside
          className="hidden min-h-0 overflow-y-auto border-r bg-muted/10 min-[1600px]:block min-[1600px]:h-full"
          data-sk-slot="list-filter-panel"
          aria-label={t.collection.filters}
        >
          <FilterBarLayoutContext.Provider value={{ presentation: "panel" }}>
            {filterPanel}
          </FilterBarLayoutContext.Provider>
        </aside>
      ) : null}
      <div
        className={cn(
          "@container flex min-h-0 min-w-0 flex-1 flex-col min-[1600px]:h-full",
          filterPanel && "min-[1600px]:pl-4",
        )}
      >
        {toolbar || showColumnPicker ? (
          <div className="flex flex-wrap items-center gap-2 pb-2" data-sk-slot="list-toolbar">
            <FilterBarLayoutContext.Provider value={{ mobileOnly: Boolean(filterPanel) }}>
              {toolbar}
            </FilterBarLayoutContext.Provider>
            {resultCount}
            {showColumnPicker ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    className="ms-auto hidden @2xl:inline-flex"
                    data-testid={`${collectionId}-columns`}
                  >
                    <Columns3 data-icon="inline-start" />
                    {t.table.columns}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuLabel>{t.table.columns}</DropdownMenuLabel>
                  <DropdownMenuGroup>
                    {columns.map((column) => (
                      <DropdownMenuCheckboxItem
                        key={column.id}
                        checked={!hidden.has(column.id)}
                        disabled={!hidden.has(column.id) && visible.length === 1}
                        onCheckedChange={(checked) => {
                          const next = new Set(hidden);
                          if (checked) next.delete(column.id);
                          else next.add(column.id);
                          setHidden(next);
                        }}
                      >
                        {column.header}
                      </DropdownMenuCheckboxItem>
                    ))}
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </div>
        ) : (
          resultCount
        )}
        {groupingTabs ? (
          <div className="shrink-0 pb-3" data-sk-slot="list-grouping">
            {groupingTabs}
          </div>
        ) : null}
        <div
          className={cn(
            "@container hidden min-h-0 overflow-auto @xl:block",
            stateOnly ? null : "rounded-lg border",
          )}
          data-list-scroller=""
          data-testid={`${collectionId}-desktop`}
        >
          {stateOnly ? stateBlock : null}
          <Table className={stateOnly ? "hidden" : undefined}>
            <TableHeader className="sticky top-0 z-10 bg-background">
              <TableRow>
                {visible.map((column, index) => (
                  <TableHead
                    key={column.id}
                    style={{ width: widths[index] }}
                    className={cn(
                      column.width,
                      column.align === "end" && "text-right",
                      priorityClass(column.priority),
                    )}
                  >
                    {column.header}
                  </TableHead>
                ))}
                {hasActionColumn ? (
                  <TableHead
                    className="text-right"
                    style={{ width: actionWidth }}
                    data-slot="row-actions-head"
                  >
                    <span className={rowActionsFit === "menu" ? "sr-only" : undefined}>
                      {t.table.actions}
                    </span>
                  </TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody
              data-sk-slot={showSkeleton ? "data-state" : undefined}
              data-sk-state={showSkeleton ? "loading" : undefined}
              data-loading-phase={showSkeleton ? phase : undefined}
              aria-busy={showSkeleton ? true : undefined}
              className={arrivedContent ? "sk-fade-in" : undefined}
            >
              {showSkeleton ? (
                Array.from({ length: SKELETON_ROWS }, (_, rowIndex) => (
                  <TableRow
                    key={rowIndex}
                    className={cn(
                      "h-11 hover:bg-transparent",
                      phase === "reserve" ? "invisible" : "sk-fade-in",
                    )}
                    data-testid={`${collectionId}-skeleton-row-${rowIndex}`}
                  >
                    {visible.map((column, columnIndex) => (
                      <TableCell
                        key={column.id}
                        style={{ width: widths[columnIndex] }}
                        className={priorityClass(column.priority)}
                      >
                        <Skeleton
                          className={cn(
                            "h-4",
                            SKELETON_WIDTHS[(rowIndex + columnIndex) % SKELETON_WIDTHS.length],
                          )}
                        />
                      </TableCell>
                    ))}
                    {hasActionColumn ? <TableCell style={{ width: actionWidth }} /> : null}
                  </TableRow>
                ))
              ) : failed || isEmpty ? (
                <TableRow>
                  <TableCell colSpan={bodySpan}>{stateBlock}</TableCell>
                </TableRow>
              ) : (
                rows.map(({ row, leaving }, index) => {
                  const heading = headingAt(index);
                  const open = openFor(row, leaving);
                  return (
                    <Fragment key={getRowId ? getRowId(row) : index}>
                      {heading ? (
                        <TableRow data-slot="group-heading" className="hover:bg-transparent">
                          <TableCell
                            colSpan={bodySpan}
                            className="sticky top-9 z-[5] bg-muted py-1.5 shadow-[inset_0_-1px_0_var(--border)]"
                          >
                            <GroupHeading label={heading} />
                          </TableCell>
                        </TableRow>
                      ) : null}
                      <TableRow
                        data-sk-slot={leaving ? undefined : "list-row"}
                        aria-hidden={leaving ? true : undefined}
                        className={cn("h-11", open && "cursor-pointer", rowClass(row, leaving))}
                        data-testid={leaving ? undefined : `${collectionId}-row-${index}`}
                        onClick={
                          open
                            ? (event) => {
                                if (opensRow(event)) open();
                              }
                            : undefined
                        }
                      >
                        {visible.map((column, columnIndex) => (
                          <TableCell
                            key={column.id}
                            style={{ width: widths[columnIndex] }}
                            className={cn(
                              "min-w-0",
                              column.align === "end" && "text-right",
                              priorityClass(column.priority),
                              columnIndex === 0 ? "font-medium" : "text-muted-foreground",
                            )}
                          >
                            {open && column.id === linkColumnId ? (
                              <LinkedCell
                                owns={Boolean(column.ownsRowLink)}
                                target={linkTarget(row, open, `${collectionId}-row-link-${index}`)}
                              >
                                {column.cell(row, index)}
                              </LinkedCell>
                            ) : (
                              column.cell(row, index)
                            )}
                          </TableCell>
                        ))}
                        {hasActionColumn ? (
                          <TableCell
                            className="whitespace-nowrap"
                            style={{ width: actionWidth }}
                            data-slot="row-actions"
                          >
                            <span className="flex max-w-full flex-wrap items-center justify-end gap-1">
                              {rowActions?.(row, index)}
                            </span>
                          </TableCell>
                        ) : null}
                      </TableRow>
                    </Fragment>
                  );
                })
              )}
            </TableBody>
          </Table>
          {infinite && !showSkeleton && !failed ? (
            <InfiniteSentinel infinite={infinite} testId={`${collectionId}-more`} />
          ) : null}
        </div>
        <div
          className={cn("min-h-0 overflow-y-auto", cards)}
          data-list-scroller=""
          data-testid={`${collectionId}-mobile`}
        >
          {showSkeleton ? (
            <div
              className={cn(MOBILE_LIST, phase === "reserve" ? "invisible" : "sk-fade-in")}
              data-sk-slot="data-state"
              data-sk-state="loading"
              aria-busy="true"
            >
              {Array.from({ length: SKELETON_ROWS }, (_, cardIndex) => (
                <div key={cardIndex} className={cn(MOBILE_CARD, "grid-cols-1")}>
                  {Array.from({ length: 1 + MOBILE_CARD_FACTS }, (_, line) => (
                    <span key={line} className="flex h-5 items-center">
                      <Skeleton
                        className={cn(
                          line === 0 ? "h-3.5" : "h-3",
                          SKELETON_WIDTHS[(cardIndex + line) % SKELETON_WIDTHS.length],
                        )}
                      />
                    </span>
                  ))}
                </div>
              ))}
            </div>
          ) : failed || isEmpty ? (
            stateBlock
          ) : (
            <div className={cn(MOBILE_LIST, arrivedContent && "sk-fade-in")}>
              {rows.map(({ row, leaving }, index) => {
                const heading = headingAt(index);
                const open = openFor(row, leaving);
                const named = open
                  ? visible.find((column) => column.id === linkColumnId)
                  : undefined;
                const title = named ?? visible[0];
                const facts = visible
                  .filter((column) => column !== title && column.priority !== "low")
                  .slice(0, MOBILE_CARD_FACTS);
                const actions = rowActions?.(row, index);
                return (
                  <Fragment key={getRowId ? getRowId(row) : index}>
                    {heading ? (
                      <div
                        data-slot="group-heading"
                        className="sticky top-0 z-[5] bg-muted px-3 py-1.5"
                      >
                        <GroupHeading label={heading} />
                      </div>
                    ) : null}
                    <div
                      className={cn(
                        MOBILE_CARD,
                        "grid-cols-[minmax(0,1fr)_auto] items-center text-left",
                        open && "cursor-pointer transition-colors hover:bg-muted/50",
                        rowClass(row, leaving),
                      )}
                      onClick={
                        open
                          ? (event) => {
                              if (opensRow(event)) open();
                            }
                          : undefined
                      }
                      aria-hidden={leaving ? true : undefined}
                      data-testid={leaving ? undefined : `${collectionId}-mobile-row-${index}`}
                      data-sk-slot={leaving ? undefined : "list-row"}
                      data-action-scope="row"
                    >
                      {title ? (
                        <span
                          className="col-start-1 min-w-0 break-words font-medium"
                          data-sk-slot="card-title"
                        >
                          {open && title === named ? (
                            <LinkedCell
                              owns={Boolean(title.ownsRowLink)}
                              target={linkTarget(
                                row,
                                open,
                                `${collectionId}-mobile-row-link-${index}`,
                              )}
                            >
                              {title.cell(row, index)}
                            </LinkedCell>
                          ) : (
                            title.cell(row, index)
                          )}
                        </span>
                      ) : null}
                      {facts.map((column) => (
                        <span
                          key={column.id}
                          className="col-start-1 min-w-0 break-words text-sm text-muted-foreground"
                          data-sk-slot="card-fact"
                        >
                          {column.cardLabel ? `${column.header} ` : null}
                          {column.cell(row, index)}
                        </span>
                      ))}
                      {actions ? (
                        <span
                          className="col-start-2 row-start-1 flex items-center gap-1 self-center"
                          style={{ gridRowEnd: `span ${1 + facts.length}` }}
                        >
                          {actions}
                        </span>
                      ) : null}
                    </div>
                  </Fragment>
                );
              })}
            </div>
          )}
          {infinite && !showSkeleton && !failed ? (
            <InfiniteSentinel infinite={infinite} testId={`${collectionId}-mobile-more`} />
          ) : null}
        </div>
      </div>
    </div>
  );
}
