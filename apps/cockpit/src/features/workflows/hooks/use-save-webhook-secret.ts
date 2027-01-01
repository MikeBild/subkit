import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { apiCall } from "@/api/call";
import { reportFailure } from "@/lib/action-failure";
import { useI18n } from "@/lib/i18n-context";

export function useSaveWebhookSecret({
  hookId,
  workflowId,
  testId,
  onSaved,
}: {
  hookId: string;
  workflowId: string;
  testId: string;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: (value: string) =>
      apiCall("put", "/v1/webhooks/inbound/{id}/secret", {
        path: { id: hookId },
        body: { secret: value },
      }),
    retry: false,
    gcTime: 0,
    meta: { sensitive: true },
    onSuccess: async () => {
      save.reset();
      onSaved();
      toast.success(t("webhookSecret.saved"));
      await client.invalidateQueries({ queryKey: ["workflow-invocation", workflowId] });
    },
    onError: (failure) => {
      save.reset();
      reportFailure(t("webhookSecret.failed"), failure, { scope: testId });
    },
  });
  return save;
}
