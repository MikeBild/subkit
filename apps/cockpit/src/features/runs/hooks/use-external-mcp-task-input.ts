import type { components } from "@cli-core/engine-api/openapi";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { apiCall } from "@/api/call";
import { reportFailure } from "@/lib/action-failure";
import { useI18n } from "@/lib/i18n-context";

type PendingTasks = components["schemas"]["ExternalMcpTaskInputsResponse"];

export function useExternalMcpTaskInput(executionId: string) {
  const { t } = useI18n();
  const client = useQueryClient();
  const tasks = useQuery({
    queryKey: ["run-mcp-task-inputs", executionId],
    queryFn: () =>
      apiCall("get", "/v1/executions/{id}/mcp-task-inputs", { path: { id: executionId } }),
    refetchInterval: 2_000,
  });
  const submit = useMutation({
    mutationFn: async (input: {
      taskId: string;
      requestId: string;
      revision: string;
      input: unknown;
    }) =>
      await apiCall("post", "/v1/executions/{id}/mcp-task-inputs/{external_task_id}", {
        path: { id: executionId, external_task_id: input.taskId },
        body: {
          input_request_id: input.requestId,
          input_request_revision: input.revision,
          input: input.input,
        },
      }),
    onSuccess: async () => {
      toast.success(t("runs.mcpTaskInput.sent"));
      await client.invalidateQueries({ queryKey: ["run-mcp-task-inputs", executionId] });
      await client.invalidateQueries({ queryKey: ["run", executionId] });
      await client.invalidateQueries({ queryKey: ["runs"] });
    },
    onError: (error) => reportFailure(t("runs.mcpTaskInput.failed"), error),
  });
  return {
    tasks,
    submit,
    items: (tasks.data as PendingTasks | undefined)?.items ?? [],
  };
}
