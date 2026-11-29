import { useQuery } from "@tanstack/react-query";
import { apiCall } from "@/api/call";

export function useTelegramChannelStatus(tenantId: string) {
  return useQuery({
    queryKey: ["telegram-status", tenantId],
    queryFn: ({ signal }) => apiCall("get", "/v1/channels/telegram/status", { signal }),
  });
}
