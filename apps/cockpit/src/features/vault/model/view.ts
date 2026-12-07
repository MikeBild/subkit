import {
  VAULT_KIND_FROM_ENGINE,
  VAULT_VIEW_KINDS,
  type VaultItemView,
  VaultItemViewSchema,
  type VaultViewKind,
  vaultSummary,
} from "@catalog/catalog/vault.ts";
import type { CollectionConfig } from "@ui/lib/collection";
import type { OverviewItem } from "@/api/vault";
import type { TranslationKey } from "@/lib/i18n";
import { metadataOf } from "./entries";
import { overviewKey } from "./overview";
import type { VaultItem } from "./vault";

export type VaultEntry =
  | {
      readonly type: "stored";
      readonly key: string;
      readonly view: VaultItemView;
      readonly item: VaultItem;
    }
  | {
      readonly type: "managed";
      readonly key: string;
      readonly view: VaultItemView;
      readonly item: OverviewItem;
    };

const MANAGED_KIND = {
  vault: "api_key",
  connector: "oauth",
  template_client: "oauth",
  outbound_connection: "oauth",
  chat_workspace: "oauth",
  channel_setting: "oauth",
  ai_connection: "api_key",
  ai_setting: "api_key",
  device: "api_key",
} as const satisfies Record<OverviewItem["source"], VaultViewKind>;

const clip = (text: string, max: number) => text.slice(0, max);

type Candidate = { id: string; name: string; kind: VaultViewKind } & Record<string, unknown>;

function safeView(candidate: Candidate): VaultItemView {
  const parsed = VaultItemViewSchema.safeParse(candidate);
  if (parsed.success) return parsed.data;
  return { id: candidate.id, name: candidate.name, kind: candidate.kind, metadata: {} };
}

const pick = (meta: Record<string, unknown>, keys: readonly string[]) =>
  Object.fromEntries(keys.flatMap((key) => (meta[key] === undefined ? [] : [[key, meta[key]]])));

const META_KEYS = [
  "username_hint",
  "has_totp",
  "brand",
  "last4",
  "exp_month",
  "exp_year",
  "iban_last4",
  "country",
  "label_hint",
  "city",
] as const;

export function storedView(item: VaultItem): VaultItemView {
  const provider = item.connector?.display_name ?? item.template_slug ?? undefined;
  return safeView({
    id: clip(item.id, 64),
    name: clip(item.name, 80) || "—",
    kind: VAULT_KIND_FROM_ENGINE[item.kind],
    ...(item.description ? { description: clip(item.description, 200) } : {}),
    metadata: {
      ...pick(metadataOf(item), META_KEYS),
      ...(provider ? { provider: clip(provider, 60) } : {}),
    },
    ...(item.last_used_at ? { lastUsedAt: item.last_used_at } : {}),
  });
}

export function managedView(item: OverviewItem, name: string, description: string): VaultItemView {
  return safeView({
    id: clip(item.id, 64),
    name: clip(name, 80) || "—",
    kind: MANAGED_KIND[item.source],
    description: clip(description, 200),
    metadata: {},
    ...(item.last_used_at ? { lastUsedAt: item.last_used_at } : {}),
  });
}

export function vaultEntries(
  stored: readonly VaultItem[],
  managed: readonly OverviewItem[],
  describe: (item: OverviewItem) => { name: string; description: string },
): VaultEntry[] {
  return [
    ...stored.map(
      (item): VaultEntry => ({
        type: "stored",
        key: `stored/${item.id}`,
        view: storedView(item),
        item,
      }),
    ),
    ...managed.map((item): VaultEntry => {
      const { name, description } = describe(item);
      return {
        type: "managed",
        key: `managed/${overviewKey(item)}`,
        view: managedView(item, name, description),
        item,
      };
    }),
  ];
}

export function vaultCollectionConfig(
  t: (key: TranslationKey) => string,
  kindLabel: Readonly<Record<VaultViewKind, string>>,
): CollectionConfig<VaultEntry> {
  return {
    id: (entry) => entry.key,
    text: (entry) =>
      [
        entry.view.name,
        entry.view.description,
        kindLabel[entry.view.kind],
        vaultSummary(entry.view),
        entry.type === "stored" ? entry.item.connector?.display_name : undefined,
      ]
        .filter(Boolean)
        .join(" "),
    filters: [
      { id: "all", label: t("col.filter.all"), test: () => true },
      ...VAULT_VIEW_KINDS.map((kind) => ({
        id: kind,
        label: kindLabel[kind],
        test: (entry: VaultEntry) => entry.view.kind === kind,
      })),
    ],
    groupings: [
      { id: "kind", label: t("col.group.kind"), key: (entry) => kindLabel[entry.view.kind] },
      { id: "none", label: t("col.group.none"), key: null },
    ],
    order: VAULT_VIEW_KINDS.map((kind) => kindLabel[kind]),
    limit: 50,
    flatLimit: 100,
    defaultView: "rows",
  };
}
