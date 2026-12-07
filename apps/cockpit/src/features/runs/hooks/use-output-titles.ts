import { type FieldTitles, schemaFieldTitles } from "@catalog/catalog/record.ts";
import { useQuery } from "@tanstack/react-query";
import { apiCall } from "@/api/call";
import { useI18n } from "@/lib/i18n-context";

const NONE: FieldTitles = {};

export function useOutputTitles(workflowId: string | null | undefined): FieldTitles {
  const { locale } = useI18n();
  const workflow = useQuery({
    queryKey: ["workflow-output-schema", workflowId ?? ""],
    enabled: Boolean(workflowId),
    retry: false,
    staleTime: 60_000,
    queryFn: () => apiCall("get", "/v1/workflows/{id}", { path: { id: workflowId ?? "" } }),
    select: (record) => (record as { output_schema?: unknown }).output_schema ?? null,
  });
  return workflow.data ? schemaFieldTitles(workflow.data, locale) : NONE;
}
