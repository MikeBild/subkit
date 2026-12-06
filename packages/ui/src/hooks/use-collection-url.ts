import {
  type CollectionConfig,
  type CollectionState,
  fromSearchParams,
  initialCollectionState,
  toSearchParams,
} from "@ui/lib/collection";
import { useMemo, useRef } from "react";

export interface CollectionUrl {
  defaultState: Partial<CollectionState>;
  onStateChange(state: CollectionState): void;
}

export function useCollectionUrl<T>(
  config: CollectionConfig<T>,
  search: string,
  replace: (search: string) => void,
): CollectionUrl {
  const initial = useRef(search);
  const latest = useRef(replace);
  latest.current = replace;
  return useMemo(() => {
    const defaults = initialCollectionState(config);
    return {
      defaultState: fromSearchParams(new URLSearchParams(initial.current), config),
      onStateChange: (state: CollectionState) => {
        const next = toSearchParams(state, defaults).toString();
        latest.current(next ? `?${next}` : "");
      },
    };
  }, [config]);
}
