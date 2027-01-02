import { useRouterState } from "@tanstack/react-router";
import { useCallback, useMemo } from "react";
import { type SourceView, sourceView } from "@/features/knowledge/model/knowledge";
import {
  SOURCE_KIND_KEY,
  SOURCE_STATUS_KEY,
  sectionTotal,
  sourceGroupings,
  sourceSearchWords,
} from "@/features/knowledge/model/source-list-model";
import { humanizeCategory } from "@/features/workflows/model";
import type { Translate } from "@/lib/i18n";
import { useSources } from "../queries";
import { useKnowledgeCollection } from "./use-knowledge-collection";

const groupings = (t: Translate, other: string) =>
  sourceGroupings({
    category: (category) => humanizeCategory(category, other),
    status: (status) => t(SOURCE_STATUS_KEY[status]),
    kind: (kind) => t(SOURCE_KIND_KEY[kind]),
    groupCategory: t("kn.groups.category"),
    groupStatus: t("kn.groups.status"),
    groupKind: t("kn.groups.kind"),
  });

const MAX_SEARCH = 200;

const words = (t: Translate, x: SourceView) =>
  sourceSearchWords(x, (kind) => t(SOURCE_KIND_KEY[kind]));

export function useSourceList() {
  const query = useSources();
  const address = useRouterState({ select: (state) => state.location.searchStr });
  const search = (new URLSearchParams(address).get("q") ?? "").trim().slice(0, MAX_SEARCH);
  const beyondLoaded = query.data?.truncated === true && search !== "";
  const matches = useSources(beyondLoaded, search || undefined);
  const found = beyondLoaded ? matches.data?.items : undefined;
  const views = useMemo(() => {
    const items = new Map((query.data?.items ?? []).map((item) => [item.id, item]));
    for (const item of found ?? []) items.set(item.id, item);
    return [...items.values()].map(sourceView);
  }, [query.data, found]);
  const foundIds = useMemo(() => new Set((found ?? []).map((item) => item.id)), [found]);
  const searchWords = useCallback(
    (t: Translate, item: SourceView) =>
      foundIds.has(item.id) ? [...words(t, item), search] : words(t, item),
    [foundIds, search],
  );
  const model = useKnowledgeCollection(views, groupings, searchWords);
  return {
    query,
    matches,
    searching: beyondLoaded && matches.isPending,
    views,
    model,
    sections: sectionTotal(model.result.shown),
  };
}
