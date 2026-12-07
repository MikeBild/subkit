import { Button } from "@ui/atoms/button";
import { Skeleton } from "@ui/atoms/skeleton";
import { useI18n } from "@ui/lib/ui-context";
import { cn } from "@ui/lib/utils";
import { SearchInput } from "@ui/molecules/search-input";
import type { ReactNode } from "react";

const GROUP_HEADING = "px-2 pb-1 text-xs font-semibold text-muted-foreground";
const GROUP_ITEMS = "flex flex-col gap-0.5";
const ITEM = "group relative flex min-w-0 items-center gap-2 rounded-control px-2 py-1.5";
const ITEM_BODY = "flex min-w-0 flex-1 flex-col gap-0.5";
const ITEM_TITLE_ROW = "flex min-w-0 items-center gap-2";
const SKELETON_GROUPS = [2, 3] as const;

export interface GroupedListGroup<T> {
  id: string;
  label: string;
  items: readonly T[];
}

export function GroupedList<T>({
  label,
  groups,
  itemKey,
  renderItem,
  search,
  actions,
  onLoadMore,
  loadMoreLabel,
  hiddenCount = 0,
  showHidden = false,
  onToggleHidden,
  hiddenLabel,
  empty,
  className,
  testId,
}: {
  label: string;
  groups: readonly GroupedListGroup<T>[];
  itemKey: (item: T) => string;
  renderItem: (item: T) => ReactNode;
  search?:
    | { value: string; onChange(value: string): void; label?: string; testId?: string }
    | undefined;
  actions?: ReactNode;
  onLoadMore?: (() => void) | undefined;
  loadMoreLabel?: string | undefined;
  hiddenCount?: number;
  showHidden?: boolean;
  onToggleHidden?: (() => void) | undefined;
  hiddenLabel?: string | undefined;
  empty?: ReactNode;
  className?: string | undefined;
  testId?: string | undefined;
}) {
  const { t } = useI18n();
  const filled = groups.filter((group) => group.items.length > 0);
  return (
    <nav
      aria-label={label}
      data-slot="grouped-list"
      data-testid={testId}
      className={cn("flex min-h-0 flex-col gap-2", className)}
    >
      {search || actions ? (
        <div className="flex items-center gap-2 px-2">
          {search ? (
            <SearchInput
              value={search.value}
              onChange={search.onChange}
              label={search.label ?? t.collection.search}
              placeholder={t.collection.search}
              testId={search.testId}
            />
          ) : null}
          {actions}
        </div>
      ) : null}
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-2 pb-2">
        {filled.length === 0
          ? empty
          : filled.map((group) => (
              <section key={group.id} aria-labelledby={`grouped-list-${group.id}`}>
                <h2 id={`grouped-list-${group.id}`} className={GROUP_HEADING}>
                  {group.label}
                </h2>
                <ul className={GROUP_ITEMS}>
                  {group.items.map((item) => (
                    <li key={itemKey(item)}>{renderItem(item)}</li>
                  ))}
                </ul>
              </section>
            ))}
        {onLoadMore ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="self-start"
            onClick={onLoadMore}
          >
            {loadMoreLabel ?? t.collection.olderShow}
          </Button>
        ) : null}
        {(hiddenCount > 0 || showHidden) && onToggleHidden ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="self-start text-muted-foreground"
            aria-pressed={showHidden}
            onClick={onToggleHidden}
            data-testid={testId ? `${testId}-toggle-hidden` : undefined}
          >
            {hiddenLabel ?? t.collection.hidden(hiddenCount)}
          </Button>
        ) : null}
      </div>
    </nav>
  );
}

export function GroupedListItem({
  title,
  lead,
  meta,
  markers,
  active = false,
  onSelect,
  menu,
  testId,
}: {
  testId?: string | undefined;
  title: string;
  lead?: ReactNode;
  meta?: string | undefined;
  markers?: ReactNode;
  active?: boolean;
  onSelect(): void;
  menu?: ReactNode;
}) {
  return (
    <div
      data-active={active || undefined}
      className={cn(ITEM, "hover:bg-secondary", active && "bg-secondary")}
    >
      <button
        type="button"
        aria-current={active ? "page" : undefined}
        onClick={onSelect}
        data-testid={testId}
        className={cn(
          ITEM_BODY,
          "text-left after:absolute after:inset-0 after:rounded-control focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-ring",
        )}
      >
        <span className={ITEM_TITLE_ROW}>
          <span
            className="min-w-0 flex-1 truncate text-sm font-medium"
            data-testid={testId ? `${testId}-title` : undefined}
          >
            {title}
          </span>
          {markers ? <span className="flex shrink-0 items-center gap-1">{markers}</span> : null}
          {meta ? (
            <span
              className={cn(
                "shrink-0 text-xs text-muted-foreground tabular-nums",
                menu &&
                  "group-hover:invisible group-has-[[data-state=open]]:invisible group-has-[:focus-visible]:invisible [@media(hover:none)]:visible",
              )}
            >
              {meta}
            </span>
          ) : null}
        </span>
        {lead ? <span className="flex min-w-0 items-center gap-2">{lead}</span> : null}
      </button>
      {menu ? (
        <span className="absolute inset-y-0 right-1 z-10 flex items-center opacity-0 group-hover:opacity-100 group-has-[:focus-visible]:opacity-100 has-[[data-state=open]]:opacity-100 [@media(hover:none)]:static [@media(hover:none)]:opacity-100">
          {menu}
        </span>
      ) : null}
    </div>
  );
}

export function GroupedListSkeleton({
  groups = SKELETON_GROUPS,
  testId,
}: {
  groups?: readonly number[];
  testId?: string | undefined;
}) {
  return (
    <div aria-hidden data-slot="grouped-list-skeleton" data-testid={testId} className="contents">
      {groups.map((count, group) => (
        <div key={group}>
          <div className={cn(GROUP_HEADING, "flex h-5 items-center")}>
            <Skeleton className="h-3 w-16" />
          </div>
          <div className={GROUP_ITEMS}>
            {Array.from({ length: count }, (_, index) => (
              <div key={index} className={ITEM}>
                <div className={ITEM_BODY}>
                  <span className={ITEM_TITLE_ROW}>
                    <span className="flex h-5 min-w-0 flex-1 items-center">
                      <Skeleton className={cn("h-3.5", index % 2 ? "w-2/3" : "w-4/5")} />
                    </span>
                    <Skeleton className="h-3 w-8" />
                  </span>
                  <span className="flex h-4 items-center">
                    <Skeleton className={cn("h-3", index % 2 ? "w-1/3" : "w-1/2")} />
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
