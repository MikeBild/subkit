import { revealKey } from "@catalog/catalog/vault.ts";
import type { VaultReveal } from "@catalog/react/VaultItemView.tsx";
import { revealVaultItem } from "@/api/vault";
import { revealError } from "./model/reveal";

export const revealVault: VaultReveal = async (itemId) => {
  try {
    const result = await revealVaultItem(itemId);
    return {
      ok: true,
      values: Object.fromEntries(
        Object.entries(result.values).map(([key, value]) => [revealKey(key), String(value)]),
      ),
    };
  } catch (error) {
    return { ok: false, error: revealError(error) };
  }
};
