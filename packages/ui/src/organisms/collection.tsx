import { Button } from "@ui/atoms/button";
import { Checkbox } from "@ui/atoms/checkbox";
import { KindIcon } from "@ui/atoms/kind-icon";
import { Pill, type Tone } from "@ui/atoms/pill";
import { RunBars } from "@ui/atoms/run-bars";
import { Skeleton } from "@ui/atoms/skeleton";
import { StatusDot } from "@ui/atoms/status-dot";
import type { CollectionModel } from "@ui/hooks/use-collection";
import { useHotkeys } from "@ui/hooks/use-hotkeys";
import { type CollectionView, stepActive, visibleIds } from "@ui/lib/collection";
import type { EntityKind, FlowStep } from "@ui/lib/flow-vocabulary";
import type { RunOutcome } from "@ui/lib/run-history";
import { useI18n } from "@ui/lib/ui-context";
import { cn } from "@ui/lib/utils";
import { EmptyState } from "@ui/molecules/empty-state";
import { FilterChips } from "@ui/molecules/filter-chips";
import { FlowChain } from "@ui/molecules/flow-chain";
import { SearchInput } from "@ui/molecules/search-input";
import { SegmentedControl } from "@ui/molecules/segmented-control";
import { ChevronRight } from "lucide-react";
import { type ReactNode, useId, useState } from "react";

export interface CollectionEntry {
  title: string;
  sub?: string | undefined;
  subLayout?: "truncate" | "wrap" | undefined;
  meta?: string | undefined;
  chain?: readonly FlowStep[] | undefined;
  bars?: readonly RunOutcome[] | undefined;
  lead?: EntityKind | undefined;
  state?: { label: string; tone: Tone; hint?: string | undefined } | undefined;
  status?: { label: string; tone: Tone } | undefined;
  action?: { label: string; onAction(): void } | undefined;
  onOpen?: (() => void) | undefined;
}

export interface CollectionLoadMore {
  pending: boolean;
  onLoad(): void;
}

export interface CollectionBulkAction<T> {
  id: string;
  label: string;
  applies?: ((item: T) => boolean) | undefined;
  onAction(selected: readonly T[]): void;
}

const TILE_GRID = "grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-3";
const ROW_LIST = "divide-y overflow-hidden rounded-panel border bg-card";
const ROW_ITEM = "relative flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3";
const TILE_ITEM = "relative flex min-w-0 flex-col gap-3 rounded-panel border bg-card p-4";
const SKELETON_ITEMS = 6;

function State({ entry }: { entry: CollectionEntry }) {
  if (!entry.state) return null;
  const pill = <Pill tone={entry.state.tone}>{entry.state.label}</Pill>;
  if (!entry.state.hint) return pill;
  return (
    <span title={entry.state.hint} className="inline-flex">
      {pill}
      <span className="sr-only">{entry.state.hint}</span>
    </span>
  );
}

function ChainSkeleton() {
  return (
    <span aria-hidden className="inline-flex items-center gap-0.5">
      {[0, 1, 2, 3].map((index) => (
        <span key={index} className="inline-flex items-center gap-0.5">
          <Skeleton className="size-5 rounded-[5px]" />
          {index < 3 ? <span className="size-3" /> : null}
        </span>
      ))}
    </span>
  );
}

export interface CollectionSkeletonShape {
  lead?: "chain" | "icon" | undefined;
  bars?: boolean | undefined;
  action?: boolean | undefined;
}

const DEFAULT_SKELETON: CollectionSkeletonShape = { lead: "chain", bars: true };

function LeadSkeleton({ lead }: { lead: CollectionSkeletonShape["lead"] }) {
  if (lead === "icon") return <Skeleton className="size-8 shrink-0 rounded-full" />;
  if (lead === "chain") return <ChainSkeleton />;
  return null;
}

function CollectionSkeleton({
  tiles,
  grouped,
  shape,
}: {
  tiles: boolean;
  grouped: boolean;
  shape: CollectionSkeletonShape;
}) {
  const { t } = useI18n();
  const items = Array.from({ length: SKELETON_ITEMS }, (_, index) => index);
  return (
    <section
      data-slot="collection-skeleton"
      data-view={tiles ? "tiles" : "rows"}
      aria-busy="true"
      className="flex flex-col gap-2"
    >
      <span className="sr-only">{t.collection.loading}</span>
      {grouped ? (
        <span aria-hidden className="inline-flex items-center gap-1.5 px-1 py-1">
          <span className="size-4" />
          <Skeleton className="h-4 w-32" />
        </span>
      ) : null}
      <ul aria-hidden className={tiles ? TILE_GRID : ROW_LIST}>
        {items.map((index) =>
          tiles ? (
            <li key={index} className={TILE_ITEM}>
              <span className="flex min-w-0 flex-col gap-1">
                <Skeleton className={cn("h-5", index % 2 ? "w-1/2" : "w-2/3")} />
                {grouped ? null : <Skeleton className="h-4 w-24" />}
              </span>
              <LeadSkeleton lead={shape.lead} />
              <div className="mt-auto flex items-end justify-between gap-3">
                {shape.bars ? <Skeleton className="h-[18px] w-28" /> : <span />}
                <Skeleton className="h-4 w-24" />
              </div>
              {shape.action ? <Skeleton className="h-8 w-24 rounded-control" /> : null}
            </li>
          ) : (
            <li key={index} className={ROW_ITEM}>
              <LeadSkeleton lead={shape.lead} />
              <span className="flex min-w-0 flex-1 basis-48 flex-col gap-1">
                <Skeleton className={cn("h-5", index % 2 ? "w-1/3" : "w-1/2")} />
                {grouped ? null : <Skeleton className="h-4 w-24" />}
              </span>
              {shape.bars ? <Skeleton className="h-[18px] w-28" /> : null}
              <Skeleton className="h-4 w-24" />
              {shape.action ? <Skeleton className="h-8 w-24 rounded-control" /> : null}
            </li>
          ),
        )}
      </ul>
    </section>
  );
}

function Lead({ entry }: { entry: CollectionEntry }) {
  if (entry.lead) return <KindIcon kind={entry.lead} shape="circle" size="md" />;
  if (entry.chain) return <FlowChain steps={entry.chain} size="mini" />;
  return null;
}

function Status({ entry }: { entry: CollectionEntry }) {
  if (!entry.status) return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
      <StatusDot tone={entry.status.tone} />
      {entry.status.label}
    </span>
  );
}

function Title({ entry }: { entry: CollectionEntry }) {
  const text = (
    <span className="line-clamp-2 break-words" title={entry.title}>
      {entry.title}
    </span>
  );
  if (!entry.onOpen) return <span className="min-w-0 text-sm font-semibold">{text}</span>;
  return (
    <button
      type="button"
      onClick={entry.onOpen}
      className="min-w-0 text-left text-sm font-semibold after:absolute after:inset-0 after:rounded-panel focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-ring"
    >
      {text}
    </button>
  );
}

function Select({
  title,
  checked,
  onChange,
}: {
  title: string;
  checked: boolean;
  onChange(): void;
}) {
  const { t } = useI18n();
  return (
    <Checkbox
      checked={checked}
      onCheckedChange={onChange}
      aria-label={t.collection.select(title)}
      className="relative z-10"
    />
  );
}

function Action({ entry }: { entry: CollectionEntry }) {
  if (!entry.action) return null;
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      className="relative z-10 shrink-0"
      onClick={entry.action.onAction}
    >
      {entry.action.label}
    </Button>
  );
}

export function Collection<T>({
  model,
  entry,
  views = true,
  selectable = false,
  bulkActions = [],
  loading = false,
  skeleton = DEFAULT_SKELETON,
  empty,
  emptyAction,
  footerExtra,
  loadMore,
  onDone,
  keyboard = false,
  render,
  renderGroup,
  className,
}: {
  model: CollectionModel<T>;
  entry: (item: T) => CollectionEntry;
  views?: boolean;
  selectable?: boolean;
  bulkActions?: readonly CollectionBulkAction<T>[];
  loading?: boolean;
  skeleton?: CollectionSkeletonShape;
  empty?: ReactNode;
  emptyAction?: ReactNode;
  footerExtra?: string | undefined;
  loadMore?: CollectionLoadMore | undefined;
  onDone?: ((item: T) => void) | undefined;
  keyboard?: boolean;
  renderGroup?: ((items: readonly T[]) => ReactNode) | undefined;
  render?: ((item: T, view: CollectionView) => ReactNode) | undefined;
  className?: string | undefined;
}) {
  const { t } = useI18n();
  const c = t.collection;
  const { state, result, config } = model;
  const searchId = useId();
  const [active, setActive] = useState<string | null>(null);
  const ids = visibleIds(result, config.id);
  const activeItem = result.shown.find((item) => config.id(item) === active);
  const move = (step: 1 | -1) => {
    const next = stepActive(ids, active, step);
    setActive(next);
    if (next)
      document.getElementById(`${searchId}-${next}`)?.scrollIntoView?.({ block: "nearest" });
  };
  useHotkeys({ "/": () => document.getElementById(searchId)?.focus() });
  useHotkeys(
    {
      j: () => move(1),
      k: () => move(-1),
      x: () => {
        if (active && selectable) model.toggleSelect(active);
      },
      e: () => {
        if (activeItem && onDone) onDone(activeItem);
      },
      ...(activeItem ? { enter: () => entry(activeItem).onOpen?.() } : {}),
    },
    { enabled: keyboard },
  );
  const dirty = state.q !== model.defaults.q || result.filter !== model.defaults.filter;
  const tiles = views && state.view === "tiles";
  const grouped =
    (config.groupings.find((entry) => entry.id === state.group)?.key ?? null) !== null;
  const custom = (item: T, view: CollectionView) => {
    const id = config.id(item);
    return (
      <li
        key={id}
        id={`${searchId}-${id}`}
        data-active={active === id || undefined}
        className={cn("min-w-0", active === id && "rounded-panel ring-2 ring-ring")}
      >
        {render?.(item, view)}
      </li>
    );
  };
  const subOf = (view: CollectionEntry, group: string) =>
    view.sub && !(grouped && view.sub === group) ? view.sub : undefined;
  const row = (item: T, group: string) => {
    if (render) return custom(item, "rows");
    const view = entry(item);
    const sub = subOf(view, group);
    const id = config.id(item);
    const checked = model.isSelected(item);
    return (
      <li
        key={id}
        id={`${searchId}-${id}`}
        data-selected={checked || undefined}
        data-active={active === id || undefined}
        className={cn(
          ROW_ITEM,
          checked && "bg-muted",
          active === id && "ring-2 ring-ring ring-inset",
        )}
      >
        {selectable ? (
          <Select title={view.title} checked={checked} onChange={() => model.toggleSelect(id)} />
        ) : null}
        <Lead entry={view} />
        <span className="flex min-w-0 flex-1 basis-48 flex-col">
          <Title entry={view} />
          {sub ? (
            <span
              className={cn(
                "text-xs text-muted-foreground",
                view.subLayout === "wrap" ? "whitespace-normal break-words" : "truncate",
              )}
            >
              {sub}
            </span>
          ) : null}
        </span>
        {view.bars ? <RunBars history={view.bars} /> : null}
        <Status entry={view} />
        <State entry={view} />
        {view.meta ? (
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{view.meta}</span>
        ) : null}
        <Action entry={view} />
      </li>
    );
  };
  const tile = (item: T, group: string) => {
    if (render) return custom(item, "tiles");
    const view = entry(item);
    const sub = subOf(view, group);
    const id = config.id(item);
    const checked = model.isSelected(item);
    return (
      <li
        key={id}
        id={`${searchId}-${id}`}
        data-selected={checked || undefined}
        data-active={active === id || undefined}
        className={cn(
          TILE_ITEM,
          "hover:border-ring/60",
          checked && "border-ring ring-1 ring-ring",
          active === id && "ring-2 ring-ring",
        )}
      >
        <div className="flex min-w-0 items-start gap-2">
          {selectable ? (
            <Select title={view.title} checked={checked} onChange={() => model.toggleSelect(id)} />
          ) : null}
          <span className="flex min-w-0 flex-1 flex-col">
            <Title entry={view} />
            {sub ? (
              <span
                className={cn(
                  "text-xs text-muted-foreground",
                  view.subLayout === "wrap" ? "whitespace-normal break-words" : "truncate",
                )}
              >
                {sub}
              </span>
            ) : null}
            {view.state ? (
              <span className="mt-2 flex">
                <State entry={view} />
              </span>
            ) : null}
          </span>
        </div>
        <Status entry={view} />
        {view.lead || view.chain ? <Lead entry={view} /> : null}
        <div className="mt-auto flex min-w-0 items-end justify-between gap-3">
          {view.bars ? <RunBars history={view.bars} /> : <span />}
          {view.meta ? (
            <span className="shrink-0 text-xs text-muted-foreground">{view.meta}</span>
          ) : null}
        </div>
        {view.action ? <Action entry={view} /> : null}
      </li>
    );
  };
  return (
    <div data-slot="collection" className={cn("flex min-w-0 flex-col gap-4", className)}>
      <div className="flex flex-wrap items-center gap-3">
        <SearchInput
          id={searchId}
          value={state.q}
          onChange={model.setQuery}
          label={c.search}
          className="max-w-xs"
        />
        {loading ? (
          <span aria-hidden className="flex items-center gap-2">
            <Skeleton className="h-8 w-20 rounded-full" />
            <Skeleton className="h-8 w-28 rounded-full" />
          </span>
        ) : (
          <FilterChips
            chips={result.chips.filter(
              (chip, index) => index === 0 || chip.pressed || chip.count > 0,
            )}
            onChange={model.setFilter}
            label={c.filters}
          />
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {config.groupings.length > 1 ? (
            <SegmentedControl
              label={c.group}
              value={state.group}
              onValueChange={model.setGroup}
              options={config.groupings.map((grouping) => ({
                value: grouping.id,
                label: grouping.label,
              }))}
            />
          ) : null}
          {views ? (
            <SegmentedControl
              label={c.view}
              value={state.view}
              onValueChange={(next) => model.setView(next === "rows" ? "rows" : "tiles")}
              options={[
                { value: "rows", label: c.views.rows },
                { value: "tiles", label: c.views.tiles },
              ]}
            />
          ) : null}
        </div>
      </div>
      {selectable && result.selected.length > 0 ? (
        <div
          role="toolbar"
          aria-label={c.selection}
          className="sticky top-2 z-20 flex flex-wrap items-center gap-2 rounded-panel bg-primary px-3 py-2 text-sm text-primary-foreground"
        >
          <span className="font-semibold" aria-live="polite">
            {c.selected(result.selected.length)}
          </span>
          {bulkActions
            .filter(({ applies }) => !applies || result.selected.every(applies))
            .map((action) => (
              <Button
                key={action.id}
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => {
                  action.onAction(result.selected);
                  model.clearSelection();
                }}
              >
                {action.label}
              </Button>
            ))}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="ml-auto text-primary-foreground"
            onClick={model.clearSelection}
          >
            {c.clear}
          </Button>
        </div>
      ) : null}
      {loading ? (
        <CollectionSkeleton tiles={tiles} grouped={grouped} shape={skeleton} />
      ) : result.shown.length === 0 ? (
        (empty ?? (
          <EmptyState
            title={dirty ? c.noMatch : c.empty}
            inline
            action={
              dirty ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => model.dispatch({ type: "reset", state: model.defaults })}
                >
                  {c.reset}
                </Button>
              ) : (
                emptyAction
              )
            }
          />
        ))
      ) : (
        result.groups.map((group) => (
          <section
            key={group.key}
            aria-label={grouped ? group.label : undefined}
            className="flex flex-col gap-2"
          >
            {grouped ? (
              <h2 className="text-sm font-semibold">
                <button
                  type="button"
                  aria-expanded={group.open}
                  onClick={() => model.toggleGroup(group.key)}
                  className="inline-flex items-center gap-1.5 rounded-control px-1 py-1 hover:underline"
                >
                  <ChevronRight
                    aria-hidden
                    className={cn(
                      "size-4 text-muted-foreground transition-transform",
                      group.open && "rotate-90",
                    )}
                  />
                  {group.label}
                  <span className="text-xs font-normal tabular-nums text-muted-foreground">
                    {group.total}
                  </span>
                </button>
              </h2>
            ) : null}
            {group.open ? (
              <>
                {renderGroup ? (
                  renderGroup(group.items)
                ) : (
                  <ul className={tiles ? TILE_GRID : ROW_LIST}>
                    {group.items.map((item) =>
                      tiles ? tile(item, group.label) : row(item, group.label),
                    )}
                  </ul>
                )}
                {group.hidden > 0 || group.expanded ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="self-start"
                    aria-expanded={group.expanded}
                    onClick={() => model.toggleMore(group.key)}
                  >
                    {group.expanded ? c.less : c.more(group.total)}
                  </Button>
                ) : null}
              </>
            ) : null}
          </section>
        ))
      )}
      {loadMore && !loading ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="self-center"
          disabled={loadMore.pending}
          onClick={loadMore.onLoad}
        >
          {c.loadMore}
        </Button>
      ) : null}
      <p
        hidden={loading}
        className="text-xs text-muted-foreground"
        title={
          [footerExtra, keyboard ? c.keys : undefined].filter(Boolean).join(" · ") || undefined
        }
      >
        {c.footer(result.shown.length, result.total)}
      </p>
    </div>
  );
}
