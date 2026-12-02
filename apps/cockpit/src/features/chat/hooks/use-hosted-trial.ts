import { useQuery } from "@tanstack/react-query";
import { apiCall } from "@/api/call";

export function useHostedTrial(tenantId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["hosted-trial", tenantId],
    enabled,
    queryFn: () => apiCall("get", "/v1/identity/trial", {}),
    retry: false,
  });
}
