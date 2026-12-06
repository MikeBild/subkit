import {
  type CollectionAction,
  type CollectionConfig,
  type CollectionResult,
  type CollectionServerCounts,
  type CollectionState,
  type CollectionView,
  collectionReducer,
  deriveCollection,
  initialCollectionState,
} from "@ui/lib/collection";
import { useMemo, useState } from "react";

export interface UseCollectionOptions {
  state?: CollectionState | undefined;
  defaultState?: Partial<CollectionState> | undefined;
  onStateChange?: ((state: CollectionState) => void) | undefined;
  server?: CollectionServerCounts | undefined;
}

export interface CollectionModel<T> {
  state: CollectionState;
  defaults: CollectionState;
  result: CollectionResult<T>;
  config: CollectionConfig<T>;
  dispatch(action: CollectionAction): void;
  setQuery(q: string): void;
  setFilter(id: string): void;
  setGroup(id: string): void;
  setView(view: CollectionView): void;
  toggleSelect(id: string): void;
  selectAll(): void;
  clearSelection(): void;
  toggleGroup(key: string): void;
  toggleMore(key: string): void;
  isSelected(item: T): boolean;
}

export function useCollection<T>(
  items: readonly T[],
  config: CollectionConfig<T>,
  options: UseCollectionOptions = {},
): CollectionModel<T> {
  const defaults = useMemo(() => initialCollectionState(config), [config]);
  const [own, setOwn] = useState<CollectionState>(() =>
    initialCollectionState(config, options.defaultState),
  );
  const state = options.state ?? own;
  const server = options.server;
  const result = useMemo(
    () => deriveCollection(items, config, state, server),
    [items, config, state, server],
  );
  const dispatch = (action: CollectionAction) => {
    const next = collectionReducer(state, action);
    if (!options.state) setOwn(next);
    options.onStateChange?.(next);
  };
  const selected = new Set(state.selected);
  return {
    state,
    defaults,
    result,
    config,
    dispatch,
    setQuery: (q) => dispatch({ type: "search", q }),
    setFilter: (id) => dispatch({ type: "filter", id }),
    setGroup: (id) => dispatch({ type: "group", id }),
    setView: (view) => dispatch({ type: "view", view }),
    toggleSelect: (id) => dispatch({ type: "toggleSelect", id }),
    selectAll: () => dispatch({ type: "select", ids: result.shown.map(config.id) }),
    clearSelection: () => dispatch({ type: "clearSelection" }),
    toggleGroup: (key) => dispatch({ type: "toggleGroup", key }),
    toggleMore: (key) => dispatch({ type: "toggleMore", key }),
    isSelected: (item) => selected.has(config.id(item)),
  };
}
