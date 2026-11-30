import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { apiCall } from "@/api/call";

const path = "/v1/workspace/approval-rules";
const read = () => apiCall("get", path, {});
type View = Awaited<ReturnType<typeof read>>;
export type Rule = View["rules"][number];

export function useExternalApprovals(tenant: string) {
  const key = ["external-approvals", tenant];
  const client = useQueryClient();
  const query = useQuery({ queryKey: key, queryFn: read });
  const [draft, setDraft] = useState<{ revision: number; rules: Rule[]; adopt: string[] } | null>(
    null,
  );
  const [toolsByConnector, setToolsByConnector] = useState<Record<string, string[]>>({});
  const inspect = useMutation({
    mutationFn: (id: string) =>
      apiCall("post", "/v1/connectors/{id}/mcp/inspect", { path: { id } }),
    onSuccess: (data) =>
      setToolsByConnector((previous) => ({
        ...previous,
        [data.connector_id]: [
          ...data.tools.map((tool) => tool.name),
          ...(data.capabilities?.resources
            ? ["resources/list", "resources/templates/list", "resources/read"]
            : []),
          ...(data.capabilities?.prompts ? ["prompts/list", "prompts/get"] : []),
        ],
      })),
  });
  const [selectLegacy, setSelectLegacy] = useState(false);
  const save = useMutation({
    mutationFn: (body: NonNullable<typeof draft>) =>
      apiCall("put", path, { body: { ...body, expected_tenant_id: tenant } }),
    onSuccess: (view) => {
      client.setQueryData(key, view);
      setDraft(null);
      setSelectLegacy(false);
    },
  });
  const view = query.data?.tenant_id === tenant ? query.data : undefined;
  return {
    view,
    query,
    draft,
    setDraft,
    toolsByConnector,
    inspect,
    selectLegacy,
    setSelectLegacy,
    save,
  };
}
