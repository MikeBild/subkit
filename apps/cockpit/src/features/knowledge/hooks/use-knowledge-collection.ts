import { useMemo } from "react";
import { useUrlCollection } from "@/components/cockpit/use-url-collection";
import { humanizeCategory } from "@/features/workflows";
import { type CatalogGrouping, catalogCollectionConfig } from "@/lib/catalog-collection";
import type { Translate } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";

export interface KnowledgeRow {
  id: string;
  name: string;
  category: string;
}

export type KnowledgeGroupings<T> = (t: Translate, other: string) => CatalogGrouping<T>[];

const NO_WORDS = (): readonly string[] => [];

export function useKnowledgeCollection<T extends KnowledgeRow>(
  items: readonly T[],
  groupings: KnowledgeGroupings<T>,
  words: (t: Translate, item: T) => readonly (string | null)[] = NO_WORDS,
) {
  const { t } = useI18n();
  const other = t("catalog.categoryOther");
  const config = useMemo(
    () =>
      catalogCollectionConfig(items, {
        id: (item) => item.id,
        text: (item) =>
          [item.name, humanizeCategory(item.category, other), ...words(t, item)]
            .filter(Boolean)
            .join(" "),
        allLabel: t("common.all"),
        noGroupLabel: t("kn.groups.all"),
        categoryLabel: (category) => humanizeCategory(category, other),
        groupings: groupings(t, other),
      }),
    [items, t, other, groupings, words],
  );
  return useUrlCollection(items, config);
}
