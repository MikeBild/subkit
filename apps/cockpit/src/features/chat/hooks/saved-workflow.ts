import { useQuery } from "@tanstack/react-query";
import { apiCall } from "@/api/call";
import { useLiveQueryOptions } from "@/app/live-events";
import type { TranslationKey } from "@/lib/i18n";
import { savedWorkflowBadgeKey } from "../model/saved-badge";

export function useSavedWorkflowBadgeKey(
  workflowId: string | null,
  saved: boolean,
  permissions: readonly string[],
): TranslationKey {
  const id = saved ? workflowId : null;
  const live = useLiveQueryOptions();
  const workflow = useQuery({
    queryKey: ["workflow", id ?? "", "chat-header"],
    enabled: Boolean(id) && permissions.includes("workflow:read"),
    queryFn: () => apiCall("get", "/v1/workflows/{id}", { path: { id: id ?? "" } }),
    ...live,
  });
  return savedWorkflowBadgeKey(id ? workflow.data : null);
}
