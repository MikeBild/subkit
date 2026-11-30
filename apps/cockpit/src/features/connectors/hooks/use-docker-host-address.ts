import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiCall } from "@/api/call";
import { reportFailure } from "@/lib/action-failure";
import { useI18n } from "@/lib/i18n-context";

export function useDockerHostAddress(id: string, runTest: () => void) {
  const client = useQueryClient();
  const { t } = useI18n();
  return useMutation({
    mutationFn: (baseUrl: string) =>
      apiCall("patch", "/v1/connectors/{id}", { path: { id }, body: { base_url: baseUrl } }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["catalog-detail", "connectors", id] });
      runTest();
    },
    onError: (failure) => reportFailure(t("connectorPage.dockerHostFailed"), failure),
  });
}
