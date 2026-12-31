import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { apiCall } from "@/api/call";
import { TextField } from "@/components/cockpit/form-field";
import { ActionFailureHost, Button } from "@/components/cockpit/patterns";
import { reportFailure } from "@/lib/action-failure";
import { useI18n } from "@/lib/i18n-context";

export function WebhookSecret({
  hookId,
  workflowId,
  missing,
  canSet,
  testId,
}: {
  hookId: string;
  workflowId: string;
  missing: boolean;
  canSet: boolean;
  testId: string;
}) {
  const { t } = useI18n();
  const client = useQueryClient();
  const [secret, setSecret] = useState("");
  const [empty, setEmpty] = useState(false);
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
      setSecret("");
      toast.success(t("webhookSecret.saved"));
      await client.invalidateQueries({ queryKey: ["workflow-invocation", workflowId] });
    },
    onError: (failure) => {
      save.reset();
      reportFailure(t("webhookSecret.failed"), failure, { scope: testId });
    },
  });
  return (
    <div className="flex flex-col gap-2">
      {missing ? (
        <p
          className="rounded-lg border border-warning/50 bg-warning/10 px-3 py-2 text-sm"
          data-testid={`${testId}-missing`}
        >
          {t("webhookSecret.missingLine")}
          {canSet ? null : ` ${t("webhookSecret.askEditor")}`}
        </p>
      ) : null}
      {canSet ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const value = secret.trim();
            setEmpty(!value);
            if (value) save.mutate(value);
          }}
        >
          <ActionFailureHost scope={testId} />
          <TextField
            id={testId}
            label={t("webhookSecret.set")}
            help={t("webhookSecret.help")}
            type="password"
            value={secret}
            onChange={(value) => {
              setSecret(value);
              setEmpty(false);
            }}
            error={empty ? t("webhookSecret.empty") : null}
          />
          <Button
            type="submit"
            variant="outline"
            className="self-start"
            disabled={save.isPending}
            data-testid={`${testId}-save`}
          >
            {t("common.save")}
          </Button>
        </form>
      ) : null}
    </div>
  );
}
