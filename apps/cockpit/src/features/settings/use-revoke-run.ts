import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiCall } from "@/api/call";
import type { RunRule } from "./run-rules-model";

export function useRevokeRun(
  tenant: string,
  on: { onSuccess: (run: RunRule) => void; onError: (error: Error) => void },
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (run: RunRule) =>
      apiCall("post", "/v1/workflows/{id}/execution-authorities/{authority_id}/revoke", {
        path: { id: run.workflow_id, authority_id: run.rule_id },
      }),
    onSuccess: (_result, run) => on.onSuccess(run),
    onError: (error) => on.onError(error),
    onSettled: (_result, _error, run) =>
      Promise.all([
        client.invalidateQueries({ queryKey: ["external-approvals", tenant] }),
        client.invalidateQueries({ queryKey: ["settings-approvals"] }),
        client.invalidateQueries({ queryKey: ["attention"] }),
        client.invalidateQueries({ queryKey: ["workflow-authorities", run.workflow_id] }),
      ]),
  });
}
