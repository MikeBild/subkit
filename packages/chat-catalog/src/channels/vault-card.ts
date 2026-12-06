import { type CardChild, CardText, Field, Fields } from "chat";
import type { CardLabels } from "../cards/labels.ts";
import { type VaultItemView, vaultFields } from "../catalog/vault.ts";

export function vaultChildren(item: VaultItemView, labels: CardLabels): CardChild[] {
  const v = labels.vault;
  return [
    CardText(`**${item.name}** · ${v.kind[item.kind]}`),
    Fields(
      vaultFields(item).map((field) =>
        Field({
          label: v.field[field.key],
          value: field.secret ? `${field.display} (${v.masked})` : field.display,
        }),
      ),
    ),
  ];
}
