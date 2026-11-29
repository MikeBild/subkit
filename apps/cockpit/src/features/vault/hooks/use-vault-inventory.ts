import { useQuery } from "@tanstack/react-query";
import {
  listVaultItems,
  listVaultOverview,
  type OverviewItem,
  VAULT_KEY,
  VAULT_OVERVIEW_KEY,
} from "@/api/vault";

export function useVaultInventory(requestedScope: OverviewItem["scope"]) {
  const items = useQuery({ queryKey: VAULT_KEY, queryFn: listVaultItems });
  const overview = useQuery({
    queryKey: VAULT_OVERVIEW_KEY,
    queryFn: listVaultOverview,
    refetchInterval: requestedScope === "person" ? 15_000 : false,
  });
  return { items, overview };
}
