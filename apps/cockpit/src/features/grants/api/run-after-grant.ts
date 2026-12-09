import { useMutation, useQuery } from "@tanstack/react-query";
import { apiCall } from "@/api/call";
import { startWorkflowRun } from "@/api/workflow-run";
import { runAfterGrant } from "@/features/grants/model/run-after-grant";

export function useRunAfterGrant({
  workflowId,
  environment,
  enabled,
  onStarted,
  onFailed,
}: {
  workflowId: string;
  environment: "dev" | "prod";
  enabled: boolean;
  onStarted: (executionId: string | undefined) => void;
  onFailed: () => void;
}) {
  const inputSchema = useQuery({
    queryKey: ["workflow", workflowId, "input-schema"],
    enabled,
    queryFn: () => apiCall("get", "/v1/workflows/{id}/input-schema", { path: { id: workflowId } }),
  });
  const runPlan = runAfterGrant(inputSchema.data);
  const directRun = useMutation({
    mutationFn: (input: Parameters<typeof startWorkflowRun>[2]) =>
      startWorkflowRun(workflowId, environment, input),
    onSuccess: (result) => onStarted(result.execution_id),
    onError: onFailed,
  });

  function runIfNotStarted(result: unknown) {
    const state =
      result && typeof result === "object" && "live_test" in result
        ? (result.live_test as { state?: string } | null)?.state
        : undefined;
    if ((state ?? "not_requested") !== "not_requested" || runPlan.kind !== "start") return;
    directRun.mutate(runPlan.input);
  }

  return { runPlan, runIfNotStarted };
}
