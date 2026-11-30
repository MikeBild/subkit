import { useQuery } from "@tanstack/react-query";
import { apiCall } from "@/api/call";
import { useSession } from "@/app/session";

export function useAiConnections() {
  const session = useSession();
  return useQuery({
    queryKey: ["admin", "settings", "ai-connections", session.tenant.id],
    queryFn: () => apiCall("get", "/v1/settings/ai/connections", {}),
    retry: false,
  });
}
