import { VaultItemCard, type VaultReveal } from "@catalog/react/VaultItemView.tsx";
import { useCollection } from "@ui/hooks/use-collection";
import { useI18n as useUiI18n } from "@ui/lib/ui-context";
import { Collection } from "@ui/organisms/collection";
import { useMemo } from "react";
import { useI18n } from "@/lib/i18n-context";
import { canOnItem } from "../model/vault";
import { type VaultEntry, vaultCollectionConfig } from "../model/view";
import { revealVault } from "../reveal";

const VAULT_SKELETON = { lead: "icon", bars: false, action: true } as const;

export function VaultCollection({
  entries,
  permissions,
  onOpen,
  reveal = revealVault,
  loading = false,
}: {
  loading?: boolean;
  entries: readonly VaultEntry[];
  permissions: readonly string[];
  onOpen(entry: VaultEntry): void;
  reveal?: VaultReveal;
}) {
  const { t } = useI18n();
  const ui = useUiI18n();
  const kindLabel = ui.t.catalog.vault.kind;
  const config = useMemo(() => vaultCollectionConfig(t, kindLabel), [t, kindLabel]);
  const model = useCollection(entries, config);
  return (
    <div data-testid={loading ? "vault-loading" : "vault-list"}>
      <Collection
        model={model}
        loading={loading}
        skeleton={VAULT_SKELETON}
        entry={(entry) => ({ title: entry.view.name })}
        render={(entry, view) => (
          <VaultItemCard
            item={entry.view}
            variant={view === "rows" ? "row" : "card"}
            reveal={
              entry.type === "stored" && canOnItem(entry.item, "reveal", permissions)
                ? reveal
                : null
            }
            onOpen={() => onOpen(entry)}
          />
        )}
      />
    </div>
  );
}
