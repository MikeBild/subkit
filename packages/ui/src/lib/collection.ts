import { matches } from "./search";

export const COLLECTION_VIEWS = ["tiles", "rows"] as const;
export type CollectionView = (typeof COLLECTION_VIEWS)[number];

export interface CollectionFilter<T> {
  id: string;
  label: string;
  test: (item: T) => boolean;
  dot?: string | undefined;
}

export interface CollectionGrouping<T> {
  id: string;
  label: string;
  key: ((item: T) => string) | null;
}

export interface CollectionTopGroup<T> {
  id: string;
  label: string;
  test: (item: T) => boolean;
}

export interface CollectionConfig<T> {
  id: (item: T) => string;
  text: (item: T) => string;
  filters: readonly CollectionFilter<T>[];
  groupings: readonly CollectionGrouping<T>[];
  top?: readonly CollectionTopGroup<T>[] | undefined;
  order?: readonly string[] | undefined;
  limit?: number | undefined;
  flatLimit?: number | undefined;
  defaultView?: CollectionView | undefined;
}

export interface CollectionState {
  q: string;
  filter: string;
  group: string;
  view: CollectionView;
  selected: readonly string[];
  collapsed: readonly string[];
  expanded: readonly string[];
}

export type CollectionAction =
  | { type: "search"; q: string }
  | { type: "filter"; id: string }
  | { type: "group"; id: string }
  | { type: "view"; view: CollectionView }
  | { type: "toggleSelect"; id: string }
  | { type: "select"; ids: readonly string[] }
  | { type: "clearSelection" }
  | { type: "toggleGroup"; key: string }
  | { type: "toggleMore"; key: string }
  | { type: "reset"; state: CollectionState };

export interface CollectionGroup<T> {
  key: string;
  label: string;
  total: number;
  items: T[];
  hidden: number;
  open: boolean;
  expanded: boolean;
}

export interface CollectionChip {
  id: string;
  label: string;
  count: number;
  pressed: boolean;
  dot?: string | undefined;
}

export interface CollectionServerCounts {
  total: number;
  filters: Readonly<Record<string, number>>;
}

export interface CollectionResult<T> {
  total: number;
  shown: T[];
  groups: CollectionGroup<T>[];
  chips: CollectionChip[];
  selected: T[];
}

export const DEFAULT_GROUP_LIMIT = 6;
export const DEFAULT_FLAT_LIMIT = 25;

const toggle = (list: readonly string[], value: string) =>
  list.includes(value) ? list.filter((entry) => entry !== value) : [...list, value];

function assertNever(value: never): never {
  throw new Error(`unhandled collection action: ${JSON.stringify(value)}`);
}

export function initialCollectionState<T>(
  config: CollectionConfig<T>,
  patch: Partial<CollectionState> = {},
): CollectionState {
  return {
    q: "",
    filter: config.filters[0]?.id ?? "all",
    group: config.groupings[0]?.id ?? "none",
    view: config.defaultView ?? "tiles",
    selected: [],
    collapsed: [],
    expanded: [],
    ...patch,
  };
}

export function collectionReducer(
  state: CollectionState,
  action: CollectionAction,
): CollectionState {
  switch (action.type) {
    case "search":
      return { ...state, q: action.q };
    case "filter":
      return { ...state, filter: action.id };
    case "group":
      return { ...state, group: action.id, collapsed: [], expanded: [] };
    case "view":
      return { ...state, view: action.view };
    case "toggleSelect":
      return { ...state, selected: toggle(state.selected, action.id) };
    case "select":
      return { ...state, selected: [...new Set([...state.selected, ...action.ids])] };
    case "clearSelection":
      return { ...state, selected: [] };
    case "toggleGroup":
      return { ...state, collapsed: toggle(state.collapsed, action.key) };
    case "toggleMore":
      return { ...state, expanded: toggle(state.expanded, action.key) };
    case "reset":
      return action.state;
    default:
      return assertNever(action);
  }
}

function rank(order: readonly string[], label: string) {
  const index = order.indexOf(label);
  return index < 0 ? order.length : index;
}

export function deriveCollection<T>(
  items: readonly T[],
  config: CollectionConfig<T>,
  state: CollectionState,
  server?: CollectionServerCounts | undefined,
): CollectionResult<T> {
  const found = items.filter((item) => matches(state.q, config.text(item)));
  const active = config.filters.find((filter) => filter.id === state.filter) ?? config.filters[0];
  const shown = active ? found.filter(active.test) : found;
  const grouping =
    config.groupings.find((entry) => entry.id === state.group) ?? config.groupings[0];
  const key = grouping?.key ?? null;
  const limit = key
    ? (config.limit ?? DEFAULT_GROUP_LIMIT)
    : (config.flatLimit ?? DEFAULT_FLAT_LIMIT);
  const top = key ? (config.top ?? []) : [];
  const topBuckets = top.map((entry) => ({ entry, members: [] as T[] }));
  const buckets = new Map<string, T[]>();
  for (const item of shown) {
    const pinned = topBuckets.find((bucket) => bucket.entry.test(item));
    if (pinned) {
      pinned.members.push(item);
      continue;
    }
    const label = key ? key(item) : "";
    buckets.set(label, [...(buckets.get(label) ?? []), item]);
  }
  const order = config.order ?? [];
  const lead = topBuckets
    .filter((bucket) => bucket.members.length > 0)
    .map((bucket) => ({
      id: `top-${bucket.entry.id}`,
      label: bucket.entry.label,
      members: bucket.members,
    }));
  const rest = [...buckets.entries()]
    .map(([label, members], index) => ({ label, members, index }))
    .sort((a, b) => rank(order, a.label) - rank(order, b.label) || a.index - b.index)
    .map(({ label, members }) => ({ id: label, label, members }));
  const groups = [...lead, ...rest].map(({ id, label, members }): CollectionGroup<T> => {
    const groupKey = `${grouping?.id ?? "none"}:${id}`;
    const expanded = state.expanded.includes(groupKey);
    const visible = expanded ? members : members.slice(0, limit);
    return {
      key: groupKey,
      label,
      total: members.length,
      items: visible,
      hidden: members.length - visible.length,
      open: !state.collapsed.includes(groupKey),
      expanded,
    };
  });
  const chips = config.filters.map((filter) => ({
    id: filter.id,
    label: filter.label,
    count: server?.filters[filter.id] ?? found.filter(filter.test).length,
    pressed: filter.id === (active?.id ?? ""),
    dot: filter.dot,
  }));
  const selectedIds = new Set(state.selected);
  return {
    total: server?.total ?? items.length,
    shown,
    groups,
    chips,
    selected: items.filter((item) => selectedIds.has(config.id(item))),
  };
}

export function toSearchParams(state: CollectionState, defaults: CollectionState): URLSearchParams {
  const params = new URLSearchParams();
  if (state.q !== defaults.q) params.set("q", state.q);
  if (state.filter !== defaults.filter) params.set("filter", state.filter);
  if (state.group !== defaults.group) params.set("group", state.group);
  if (state.view !== defaults.view) params.set("view", state.view);
  if (state.selected.length) params.set("selected", state.selected.join(","));
  return params;
}

const isView = (value: string | null): value is CollectionView =>
  COLLECTION_VIEWS.some((view) => view === value);

export function fromSearchParams<T>(
  params: URLSearchParams,
  config: CollectionConfig<T>,
): Partial<CollectionState> {
  const patch: Partial<CollectionState> = {};
  const q = params.get("q");
  if (q !== null) patch.q = q;
  const filter = params.get("filter");
  if (filter && config.filters.some((entry) => entry.id === filter)) patch.filter = filter;
  const group = params.get("group");
  if (group && config.groupings.some((entry) => entry.id === group)) patch.group = group;
  const view = params.get("view");
  if (isView(view)) patch.view = view;
  const selected = params.get("selected");
  if (selected) patch.selected = selected.split(",").filter(Boolean);
  return patch;
}

export function visibleIds<T>(result: CollectionResult<T>, id: (item: T) => string): string[] {
  return result.groups.flatMap((group) => (group.open ? group.items.map(id) : []));
}

export function stepActive(
  ids: readonly string[],
  current: string | null,
  step: 1 | -1,
): string | null {
  if (ids.length === 0) return null;
  const index = current === null ? -1 : ids.indexOf(current);
  if (index < 0) return step === 1 ? (ids[0] ?? null) : (ids.at(-1) ?? null);
  const next = Math.min(ids.length - 1, Math.max(0, index + step));
  return ids[next] ?? null;
}
