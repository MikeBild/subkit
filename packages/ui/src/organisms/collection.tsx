import { Button } from "@ui/atoms/button";
import { Checkbox } from "@ui/atoms/checkbox";
import { KindIcon } from "@ui/atoms/kind-icon";
import { Pill, type Tone } from "@ui/atoms/pill";
import { RunBars } from "@ui/atoms/run-bars";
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
import { type NeedsItem, NeedsStrip } from "@ui/molecules/needs-strip";
import { SearchInput } from "@ui/molecules/search-input";
import { SegmentedControl } from "@ui/molecules/segmented-control";
import { ChevronRight } from "lucide-react";
import { type ReactNode, useId, useState } from "react";

export interface CollectionEntry {
  title: string;
  sub?: string | undefined;
  meta?: string | undefined;
  chain?: readonly FlowStep[] | undefined;
  bars?: readonly RunOutcome[] | undefined;
  lead?: EntityKind | undefined;
  state?: { label: string; tone: Tone } | undefined;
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
  onAction(selected: readonly T[]): void;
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
  needs,
  empty,
  footerExtra,
  loadMore,
  onDone,
  keyboard = false,
  render,
  className,
}: {
  model: CollectionModel<T>;
  entry: (item: T) => CollectionEntry;
  views?: boolean;
  selectable?: boolean;
  bulkActions?: readonly CollectionBulkAction<T>[];
  needs?: { label: string; items: readonly NeedsItem[] } | undefined;
  empty?: ReactNode;
  footerExtra?: string | undefined;
  loadMore?: CollectionLoadMore | undefined;
  onDone?: ((item: T) => void) | undefined;
  keyboard?: boolean;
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
      enter: () => {
        if (activeItem) entry(activeItem).onOpen?.();
      },
    },
    { enabled: keyboard },
  );
  const dirty = state.q !== model.defaults.q || state.filter !== model.defaults.filter;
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
  const row = (item: T) => {
    if (render) return custom(item, "rows");
    const view = entry(item);
    const id = config.id(item);
    const checked = model.isSelected(item);
    return (
      <li
        key={id}
        id={`${searchId}-${id}`}
        data-selected={checked || undefined}
        data-active={active === id || undefined}
        className={cn(
          "relative flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3",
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
          {view.sub ? (
            <span className="truncate text-xs text-muted-foreground">{view.sub}</span>
          ) : null}
        </span>
        {view.bars ? <RunBars history={view.bars} /> : null}
        <Status entry={view} />
        {view.state ? <Pill tone={view.state.tone}>{view.state.label}</Pill> : null}
        {view.meta ? (
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{view.meta}</span>
        ) : null}
        <Action entry={view} />
      </li>
    );
  };
  const tile = (item: T) => {
    if (render) return custom(item, "tiles");
    const view = entry(item);
    const id = config.id(item);
    const checked = model.isSelected(item);
    return (
      <li
        key={id}
        id={`${searchId}-${id}`}
        data-selected={checked || undefined}
        data-active={active === id || undefined}
        className={cn(
          "relative flex min-w-0 flex-col gap-3 rounded-panel border bg-card p-4 hover:border-ring/60",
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
            {view.sub ? (
              <span className="truncate text-xs text-muted-foreground">{view.sub}</span>
            ) : null}
            {view.state ? (
              <span className="mt-2 flex">
                <Pill tone={view.state.tone}>{view.state.label}</Pill>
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
        <FilterChips
          chips={result.chips.filter(
            (chip, index) => index === 0 || chip.pressed || chip.count > 0,
          )}
          onChange={model.setFilter}
          label={c.filters}
        />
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
          {bulkActions.map((action) => (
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
      {needs ? <NeedsStrip label={needs.label} items={needs.items} /> : null}
      {result.shown.length === 0
        ? (empty ?? (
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
                ) : null
              }
            />
          ))
        : result.groups.map((group) => (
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
                  <ul
                    className={cn(
                      tiles
                        ? "grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-3"
                        : "divide-y overflow-hidden rounded-panel border bg-card",
                    )}
                  >
                    {group.items.map((item) => (tiles ? tile(item) : row(item)))}
                  </ul>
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
          ))}
      {loadMore ? (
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
