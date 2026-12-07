import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { apiCall } from "@/api/call";
import { connectorUsageBars, usageWindowStart } from "../model/connectors-model";

export const CONNECTOR_USAGE_KEY = ["catalog", "connectors", "usage"] as const;

export function useConnectorUsage(enabled: boolean) {
  const stats = useQuery({
    queryKey: CONNECTOR_USAGE_KEY,
    enabled,
    staleTime: 60_000,
    queryFn: () =>
      apiCall("get", "/v1/stats/connectors", {
        query: {
          bucket: "day",
          from: usageWindowStart(new Date()),
          tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
          group_by: "connector_id",
        },
      }),
  });
  return useMemo(() => connectorUsageBars(stats.data, new Date()), [stats.data]);
}
