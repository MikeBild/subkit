import { useQuery } from "@tanstack/react-query";
import { apiCall } from "@/api/call";
import { CONNECTOR_SETTING_PATHS } from "@/features/settings";

export function useConnectorSettings(enabled: boolean) {
  const query = useQuery({
    queryKey: ["admin", "settings"],
    enabled,
    queryFn: () => apiCall("get", "/v1/settings", {}),
  });
  const paths: readonly string[] = CONNECTOR_SETTING_PATHS;
  return (query.data?.items ?? []).filter((item) => paths.includes(item.path));
}
