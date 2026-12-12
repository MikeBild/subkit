import { useMemo } from "react";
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

const words = (t: Translate, x: SourceView) =>
  sourceSearchWords(x, (kind) => t(SOURCE_KIND_KEY[kind]));

export function useSourceList() {
  const query = useSources();
  const views = useMemo(() => (query.data?.items ?? []).map(sourceView), [query.data]);
  const model = useKnowledgeCollection(views, groupings, words);
  return { query, views, model, sections: sectionTotal(model.result.shown) };
}
