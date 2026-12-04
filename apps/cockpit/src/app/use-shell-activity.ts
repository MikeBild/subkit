import { useQuery } from "@tanstack/react-query";
import { apiCall } from "@/api/call";
import { useLiveQueryOptions } from "./live-events";
import { useSession } from "./session";
import {
  ACTIVE_RUN_STATUSES,
  SHELL_ACTIVITY_LIMIT,
  type ShellActivityView,
  shellActivity,
} from "./shell-activity-model";
import { useAttention } from "./use-attention";

/** Active runs, open task runs and the attention number, for the top bar. */
export function useShellActivity(): ShellActivityView {
  const session = useSession();
  const live = useLiveQueryOptions();
  const canRuns = session.permissions.includes("execution:read");
  const canTasks = session.permissions.includes("task:read");
  const runs = useQuery({
    queryKey: ["runs", "active"],
    enabled: canRuns,
    ...live,
    queryFn: () =>
      apiCall("get", "/v1/executions", {
        query: { status: ACTIVE_RUN_STATUSES, limit: SHELL_ACTIVITY_LIMIT },
      }),
  });
  const tasks = useQuery({
    queryKey: ["tasks", "active"],
    enabled: canTasks,
    ...live,
    queryFn: () =>
      apiCall("get", "/v1/tasks", {
        query: { lifecycle: "active", sort: "updated_at", order: "desc", limit: 50 },
      }),
  });
  const attention = useAttention(session.permissions);
  const attentionBadge =
    attention.enabled && attention.query.data && !attention.query.isError
      ? (attention.badge?.count ?? 0)
      : null;
  return shellActivity({
    runs: runs.data?.items ?? [],
    tasks: tasks.data?.items ?? [],
    attentionBadge,
  });
}
