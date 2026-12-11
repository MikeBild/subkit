import { useRouter, useRouterState } from "@tanstack/react-router";
import { type CollectionModel, useCollection } from "@ui/hooks/use-collection";
import { useCollectionUrl } from "@ui/hooks/use-collection-url";
import type { CollectionConfig, CollectionServerCounts, CollectionState } from "@ui/lib/collection";
import { absolute } from "@/app/links";

export function useUrlCollection<T>(
  items: readonly T[],
  config: CollectionConfig<T>,
  options: {
    server?: CollectionServerCounts | undefined;
    defaultState?: Partial<CollectionState> | undefined;
  } = {},
): CollectionModel<T> {
  const router = useRouter();
  const search = useRouterState({ select: (state) => state.location.searchStr });
  const url = useCollectionUrl(config, search, (next) =>
    router.history.replace(absolute(`${router.state.location.pathname}${next}`)),
  );
  return useCollection(items, config, {
    onStateChange: url.onStateChange,
    defaultState: { ...options.defaultState, ...url.defaultState },
    server: options.server,
  });
}
