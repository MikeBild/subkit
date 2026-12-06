import type { CollectionConfig, CollectionFilter } from "@ui/lib/collection";
import { categoryCounts } from "./list-state";

export interface CatalogGrouping<T> {
  id: string;
  label: string;
  key: (item: T) => string;
}

export interface CatalogCollectionSpec<T> {
  id(item: T): string;
  text(item: T): string;
  allLabel: string;
  noGroupLabel: string;
  categoryLabel(category: string): string;
  filters?: readonly CollectionFilter<T>[] | undefined;
  groupings?: readonly CatalogGrouping<T>[] | undefined;
  defaultView?: "rows" | "tiles" | undefined;
}

export const CATALOG_FLAT_LIMIT = 50;
export const CATALOG_GROUP_LIMIT = 12;

export function categoryFilterId(category: string): string {
  return `category-${category}`;
}

export function categoryOfFilter(filter: string): string | undefined {
  return filter.startsWith("category-") ? filter.slice("category-".length) : undefined;
}

export function catalogCollectionConfig<T extends { category: string }>(
  items: readonly T[],
  spec: CatalogCollectionSpec<T>,
): CollectionConfig<T> {
  const categories = categoryCounts(items);
  return {
    id: spec.id,
    text: spec.text,
    filters: [
      { id: "all", label: spec.allLabel, test: () => true },
      ...(spec.filters ?? []),
      ...(categories.length > 1
        ? categories.map(([category]) => ({
            id: categoryFilterId(category),
            label: spec.categoryLabel(category),
            test: (item: T) => item.category === category,
          }))
        : []),
    ],
    groupings: [{ id: "none", label: spec.noGroupLabel, key: null }, ...(spec.groupings ?? [])],
    defaultView: spec.defaultView ?? "rows",
    flatLimit: CATALOG_FLAT_LIMIT,
    limit: CATALOG_GROUP_LIMIT,
  };
}
