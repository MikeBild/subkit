import { useState } from "react";
import { TextField } from "@/components/cockpit/form-field";
import { ActionFailureHost, Button } from "@/components/cockpit/patterns";
import { useI18n } from "@/lib/i18n-context";
import { useSaveWebhookSecret } from "../hooks/use-save-webhook-secret";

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
  const [secret, setSecret] = useState("");
  const [empty, setEmpty] = useState(false);
  const save = useSaveWebhookSecret({ hookId, workflowId, testId, onSaved: () => setSecret("") });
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
            helpLabel={`${t("pattern.help")}: ${t("webhookSecret.set")}`}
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
