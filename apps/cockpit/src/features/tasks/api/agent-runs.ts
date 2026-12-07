import { useQueries } from "@tanstack/react-query";
import { apiCall } from "@/api/call";
import { taskKeys } from "@/features/tasks/model/task-keys";

export const AGENT_BAR_RUNS = 30;
export const AGENT_BAR_LIMIT = 60;

export function useAgentRunLists(taskIds: readonly string[]) {
  return useQueries({
    queries: taskIds.slice(0, AGENT_BAR_LIMIT).map((id) => ({
      queryKey: [...taskKeys.runs(id), "bars"],
      staleTime: 60_000,
      queryFn: () =>
        apiCall("get", "/v1/tasks/{id}/runs", {
          path: { id },
          query: { limit: AGENT_BAR_RUNS, offset: 0 },
        }),
    })),
  });
}
