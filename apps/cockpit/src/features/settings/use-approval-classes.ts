import type { components } from "@cli-core/engine-api/openapi";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiCall } from "@/api/call";

export type ApprovalClassesView = components["schemas"]["WorkspaceApprovalClasses"];
export type ApprovalClassesChange = components["schemas"]["UpdateWorkspaceApprovalClassesBody"];
export type SwitchableClass = keyof ApprovalClassesView["classes"];
export type ApprovalMode = ApprovalClassesView["classes"][SwitchableClass];
export type PresetProfile = keyof ApprovalClassesView["profiles"];

export function withMode(
  classes: ApprovalClassesView["classes"],
  kind: SwitchableClass,
  mode: ApprovalMode,
): ApprovalClassesChange {
  return { classes: { ...classes, [kind]: mode } };
}

export function useApprovalClasses(tenant: string) {
  const client = useQueryClient();
  const key = ["workspace-approval-classes", tenant] as const;
  const query = useQuery({
    queryKey: key,
    queryFn: () => apiCall("get", "/v1/workspace/approval-classes", {}),
    retry: false,
  });
  const save = useMutation({
    mutationFn: (body: ApprovalClassesChange) =>
      apiCall("put", "/v1/workspace/approval-classes", { body }),
    onSuccess: (stored) => client.setQueryData(key, stored),
  });
  const view = query.data ?? null;
  return {
    view,
    loadFailed: query.isError,
    chooseProfile: (profile: PresetProfile) => save.mutate({ profile }),
    setMode: (kind: SwitchableClass, mode: ApprovalMode) =>
      view && save.mutate(withMode(view.classes, kind, mode)),
    retry: () => save.variables !== undefined && save.mutate(save.variables),
    saving: save.isPending,
    saveError: save.isError ? save.error : null,
  };
}
