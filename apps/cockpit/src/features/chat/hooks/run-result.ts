import { useQuery } from "@tanstack/react-query";
import { apiCall } from "@/api/call";
import { payloadEvidence } from "@/features/runs";

export function useChatRunResult(executionId: string) {
  const detail = useQuery({
    queryKey: ["run", executionId],
    queryFn: () => apiCall("get", "/v1/executions/{id}", { path: { id: executionId } }),
  });
  const steps = useQuery({
    queryKey: ["run-steps", executionId],
    queryFn: () => apiCall("get", "/v1/executions/{id}/steps", { path: { id: executionId } }),
  });
  if (!detail.data) return null;
  const output = payloadEvidence(
    steps.data?.items ?? [],
    detail.data.status,
    detail.data.outcome ?? null,
  );
  return { detail: detail.data, output: output?.text ?? null };
}
