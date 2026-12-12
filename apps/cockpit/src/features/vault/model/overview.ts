import type { OverviewItem } from "@/api/vault";
import type { TranslationKey } from "@/lib/i18n";
import type { I18nValue } from "@/lib/i18n-context";
import { groupByKind, type VaultItem } from "./vault";

export const SOURCE_LABEL = {
  device: "vault.source.device",
  vault: "vault.source.vault",
  connector: "vault.kind.connector",
  template_client: "vault.kind.template_client",
  ai_connection: "vault.source.ai_connection",
  ai_setting: "vault.source.ai_setting",
  chat_workspace: "vault.source.chat_workspace",
  channel_setting: "vault.source.channel_setting",
  outbound_connection: "vault.source.outbound_connection",
} as const satisfies Record<OverviewItem["source"], TranslationKey>;

export function overviewName(item: OverviewItem, t: I18nValue["t"]) {
  if (item.source !== "device") return item.name;
  const labels: Record<string, TranslationKey> = {
    "runner-key": "vault.device.runner",
    "local-engine:database-password": "vault.device.database",
    "local-engine:master-key": "vault.device.master",
  };
  const label = labels[item.kind];
  return label ? t(label, { device: item.name }) : item.name;
}

export function overviewKey(item: OverviewItem): string {
  return [item.source, item.scope, item.id].join("/");
}

export function storedSource(kind: VaultItem["kind"]) {
  return kind === "connector" || kind === "template_client" ? kind : "vault";
}

export function isStoredSource(source: OverviewItem["source"]) {
  return source === "vault" || source === "connector" || source === "template_client";
}

export function overviewList(
  stored: readonly VaultItem[],
  overview: readonly OverviewItem[] | undefined,
  scope: OverviewItem["scope"],
) {
  const scoped = overview?.filter((item) => item.scope === scope);
  const storedIds =
    scoped && new Set(scoped.filter((item) => isStoredSource(item.source)).map((item) => item.id));
  const local = stored.filter(
    (item) => item.scope === scope && (!storedIds || storedIds.has(item.id)),
  );
  const managed = (scoped ?? []).filter((item) => !isStoredSource(item.source));
  return { stored: groupByKind(local).flatMap((group) => group.items), managed };
}
