import { useQuery } from "@tanstack/react-query";
import { apiCall } from "@/api/call";
import { useLiveQueryOptions } from "@/app/live-events";
import { type RunRail, runRail } from "../model/run-rail";
import { isExecutionRecord } from "../model/runs-model";

/**
 * The rail of one workflow run, live: it shares the run and step queries of the run detail
 * (["run", id], ["run-steps", id]), so both refresh from the same live events.
 */
export function useRunRail(
  runId: string,
  fallbackStatus: string,
  nameOf: (index: number) => string,
): RunRail {
  const live = useLiveQueryOptions();
  const detail = useQuery({
    queryKey: ["run", runId],
    enabled: Boolean(runId),
    queryFn: () => apiCall("get", "/v1/executions/{id}", { path: { id: runId } }),
    ...live,
  });
  const steps = useQuery({
    queryKey: ["run-steps", runId],
    enabled: Boolean(runId),
    queryFn: () => apiCall("get", "/v1/executions/{id}/steps", { path: { id: runId } }),
    ...live,
  });
  const run = isExecutionRecord(detail.data) ? detail.data : null;
  const outcome = (run as { outcome?: { planned_steps?: number | null } | null } | null)?.outcome;
  return runRail({
    status: run?.status ?? fallbackStatus,
    steps: steps.data?.items ?? [],
    planned: outcome?.planned_steps ?? null,
    nameOf,
  });
}
