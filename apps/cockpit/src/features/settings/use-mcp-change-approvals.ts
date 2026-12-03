import type { components } from "@cli-core/engine-api/openapi";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiCall } from "@/api/call";

export type McpChangeApprovals = components["schemas"]["WorkspaceMcpChangeApprovals"];

export function useMcpChangeApprovals(tenant: string) {
  const client = useQueryClient();
  const key = ["workspace-mcp-change-approvals", tenant] as const;
  const query = useQuery({
    queryKey: key,
    queryFn: () => apiCall("get", "/v1/workspace/mcp-change-approvals", {}),
    retry: false,
  });
  const save = useMutation({
    mutationFn: (without_grant: boolean) =>
      apiCall("put", "/v1/workspace/mcp-change-approvals", { body: { without_grant } }),
    onSuccess: (stored) => client.setQueryData(key, stored),
  });
  return {
    view: query.data ?? null,
    loadFailed: query.isError,
    change: (on: boolean) => save.mutate(on),
    retry: () => save.variables !== undefined && save.mutate(save.variables),
    saving: save.isPending,
    saveError: save.isError ? save.error : null,
  };
}
