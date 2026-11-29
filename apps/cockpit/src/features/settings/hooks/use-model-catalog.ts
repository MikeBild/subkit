import { useQuery } from "@tanstack/react-query";
import { apiCall } from "@/api/call";
import { modelCatalogQueryKey } from "../model/settings-catalog";

export function useModelCatalog(tenant: string | null, enabled: boolean) {
  return useQuery({
    queryKey: modelCatalogQueryKey(tenant),
    queryFn: () =>
      apiCall("get", "/v1/settings/catalog/models", { query: tenant ? { tenant } : {} }),
    enabled,
  });
}
