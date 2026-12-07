import { useQuery } from "@tanstack/react-query";
import { apiCall } from "@/api/call";
import { useLiveQueryOptions } from "@/app/live-events";
import { payloadEvidence } from "@/features/runs";

export function useChatRunResult(executionId: string) {
  const live = useLiveQueryOptions();
  const detail = useQuery({
    queryKey: ["run", executionId],
    queryFn: () => apiCall("get", "/v1/executions/{id}", { path: { id: executionId } }),
    ...live,
  });
  const steps = useQuery({
    queryKey: ["run-steps", executionId],
    queryFn: () => apiCall("get", "/v1/executions/{id}/steps", { path: { id: executionId } }),
    ...live,
  });
  if (!detail.data) return null;
  const output = payloadEvidence(
    steps.data?.items ?? [],
    detail.data.status,
    detail.data.outcome ?? null,
  );
  return { detail: detail.data, output: output?.text ?? null };
}
