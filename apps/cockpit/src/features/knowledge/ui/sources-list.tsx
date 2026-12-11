import type { CollectionModel } from "@ui/hooks/use-collection";
import type { EntityKind } from "@ui/lib/flow-vocabulary";
import { Collection, type CollectionEntry } from "@ui/organisms/collection";
import {
  SOURCE_TONE,
  type SourceKindView,
  type SourceView,
} from "@/features/knowledge/model/knowledge";
import { SOURCE_KIND_KEY, SOURCE_STATUS_KEY } from "@/features/knowledge/model/source-list-model";
import { humanizeCategory } from "@/features/workflows/model";
import { useI18n } from "@/lib/i18n-context";
import { plural } from "@/lib/plural";
import { KNOWLEDGE_LIST_SKELETON, useRel } from "../shell";

const SOURCE_ENTITY = {
  url: "web",
  file: "doc",
  text: "doc",
  collection: "library",
  api: "code",
} as const satisfies Record<SourceKindView, EntityKind>;

export function SourcesList({
  model,
  onOpen,
  loading = false,
}: {
  model: CollectionModel<SourceView>;
  onOpen: (id: string) => void;
  loading?: boolean;
}) {
  const { t } = useI18n();
  const rel = useRel();
  const other = t("catalog.categoryOther");
  const entry = (x: SourceView): CollectionEntry => ({
    title: x.name,
    sub: [
      x.url ?? humanizeCategory(x.category, other),
      t(SOURCE_KIND_KEY[x.kind]),
      x.status === "ingesting" ? null : plural(t, "kn.sources.sections", x.sections),
    ]
      .filter(Boolean)
      .join(" · "),
    lead: SOURCE_ENTITY[x.kind],
    status: { label: t(SOURCE_STATUS_KEY[x.status]), tone: SOURCE_TONE[x.status] },
    meta: rel(x.ingested),
    onOpen: () => onOpen(x.id),
  });
  return (
    <Collection
      model={model}
      entry={entry}
      views={false}
      loading={loading}
      skeleton={KNOWLEDGE_LIST_SKELETON}
    />
  );
}
