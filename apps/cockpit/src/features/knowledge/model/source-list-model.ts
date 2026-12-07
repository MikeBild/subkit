import type { SourceKindView, SourceStatus, SourceView } from "./knowledge";

export const SOURCE_KIND_KEY = {
  url: "kn.sources.kind.url",
  file: "kn.sources.kind.file",
  text: "kn.sources.kind.text",
  collection: "kn.sources.kind.collection",
  api: "kn.sources.kind.api",
} as const satisfies Record<SourceKindView, string>;

export const SOURCE_STATUS_KEY = {
  active: "kn.status.active",
  ingesting: "kn.sources.status.ingesting",
  failed: "kn.sources.status.failed",
  off: "kn.status.off",
} as const satisfies Record<SourceStatus, string>;

export const SOURCE_PROMPTS = [
  "kn.sources.prompt.stale",
  "kn.sources.prompt.ask",
  "kn.sources.prompt.summarize",
] as const;

export const SOURCE_STARTERS = ["handbook", "product", "faq", "api", "prices"] as const;

export interface SourceGroupLabels {
  category: (category: string) => string;
  status: (status: SourceStatus) => string;
  kind: (kind: SourceKindView) => string;
  groupCategory: string;
  groupStatus: string;
  groupKind: string;
}

export function sourceGroupings(labels: SourceGroupLabels) {
  return [
    {
      id: "category",
      label: labels.groupCategory,
      key: (x: SourceView) => labels.category(x.category),
    },
    { id: "status", label: labels.groupStatus, key: (x: SourceView) => labels.status(x.status) },
    { id: "kind", label: labels.groupKind, key: (x: SourceView) => labels.kind(x.kind) },
  ];
}

export function sourceSearchWords(
  x: SourceView,
  kindLabel: (kind: SourceKindView) => string,
): string[] {
  return [x.url ?? "", kindLabel(x.kind)].filter(Boolean);
}

export function sectionTotal(items: readonly SourceView[]): number {
  return items.reduce((n, x) => n + x.sections, 0);
}
