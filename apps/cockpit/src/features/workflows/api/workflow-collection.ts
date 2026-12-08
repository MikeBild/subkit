import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { RUN_DAYS } from "@ui/lib/run-history";
import { apiCall } from "@/api/call";
import { useLiveQueryOptions } from "@/app/live-events";
import type { WorkflowListItem } from "../model/workflow-collection";

export const WORKFLOW_PAGE = 200;

export const workflowCollectionKeys = {
  list: ["catalog", "workflows", "collection"] as const,
  stats: (workflowId: string | null) => ["workflow-run-stats", workflowId ?? "all"] as const,
};

export function windowStart(now: Date, days = RUN_DAYS): string {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (days - 1));
  return start.toISOString();
}

export function useWorkflowCollection(enabled: boolean) {
  const live = useLiveQueryOptions();
  return useInfiniteQuery({
    queryKey: workflowCollectionKeys.list,
    enabled,
    ...live,
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }) => {
      const page = await apiCall("get", "/v1/workflows", {
        query: {
          limit: WORKFLOW_PAGE,
          sort: "updated_at",
          order: "desc",
          ...(pageParam ? { cursor: pageParam } : { facets: "true" }),
        },
      });
      return {
        items: page.items,
        total: page.total,
        next: page.next_cursor ?? null,
        facets: page.facets ?? null,
      };
    },
    getNextPageParam: (last) => last.next ?? undefined,
  });
}

export function workflowServerCounts(
  first: { total: number; facets: { state: Record<string, number> } | null } | undefined,
): { total: number; filters: Record<string, number> } | undefined {
  if (!first?.facets) return undefined;
  return { total: first.total, filters: first.facets.state };
}

export function flattenWorkflows(
  pages: readonly { items: WorkflowListItem[] }[] | undefined,
): WorkflowListItem[] {
  return (pages ?? []).flatMap((page) => page.items);
}

export function useWorkflowRunStats(workflowId: string | null, enabled: boolean) {
  const live = useLiveQueryOptions();
  return useQuery({
    queryKey: workflowCollectionKeys.stats(workflowId),
    enabled,
    ...live,
    staleTime: 60_000,
    queryFn: () =>
      apiCall("get", "/v1/stats/executions", {
        query: {
          bucket: "day",
          from: windowStart(new Date()),
          tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
          group_by: "workflow_id,outcome",
          fill: "none",
          ...(workflowId ? { workflow_id: workflowId } : {}),
        },
      }),
  });
}
