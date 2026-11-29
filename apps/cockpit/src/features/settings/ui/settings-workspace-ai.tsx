import { useEffect, useState } from "react";
import { useSession } from "@/app/session";
import { Button, SectionHeading } from "@/components/cockpit/patterns";
import { AiProviderSetup } from "@/features/ai-access";
import { useI18n } from "@/lib/i18n-context";
import {
  OWN_KEY_PROVIDER_COPY,
  OWN_KEY_PROVIDERS,
  type OwnKeyProvider,
} from "../model/ai-providers";
import { aiAccessView, type PersonalDrafts } from "../model/settings-personal";

export function WorkspaceAiArea({
  drafts,
  keyInvalid,
  disabled,
  onChange,
  namedConnection,
  onManageNamed,
}: {
  drafts: PersonalDrafts;
  keyInvalid: boolean;
  disabled: boolean;
  onChange(change: PersonalDrafts): void;
  namedConnection?: { name: string; model: string } | null;
  onManageNamed?(): void;
}) {
  const { t } = useI18n();
  const session = useSession();
  const view = aiAccessView(session.ai_access, drafts);
  const [editing, setEditing] = useState(() => !view.keyStored && !namedConnection);
  useEffect(() => {
    if (keyInvalid) setEditing(true);
  }, [keyInvalid]);
  useEffect(() => {
    if (namedConnection) setEditing(false);
  }, [namedConnection]);

  const provider = namedConnection
    ? namedConnection.name
    : t(OWN_KEY_PROVIDER_COPY[view.provider].name);
  const configured =
    namedConnection !== undefined && namedConnection !== null ? true : view.keyStored;
  const action = t(configured ? "setup.change" : "settings.question.connections.setUp");
  const state = configured
    ? namedConnection?.model || view.model
      ? `${provider} · ${namedConnection?.model ?? view.model}`
      : provider
    : t("settings.question.connections.notSetUp");

  if (!editing)
    return (
      <section
        className="grid gap-3"
        aria-labelledby="workspace-ai-title"
        data-testid="settings-area-workspace-ai"
      >
        <div>
          <SectionHeading
            id="workspace-ai-title"
            className="text-lg leading-6 font-semibold tracking-tight"
          >
            {t("instanceSetup.step.ai")}
          </SectionHeading>
          <p
            className="mt-1 text-sm text-muted-foreground"
            data-testid="settings-workspace-ai-current"
          >
            {state}
          </p>
        </div>
        <Button
          data-testid="settings-workspace-ai-edit"
          className="justify-self-start"
          type="button"
          disabled={disabled}
          onClick={() => {
            if (namedConnection) onManageNamed?.();
            else setEditing(true);
          }}
        >
          {action}
        </Button>
      </section>
    );

  return (
    <div data-testid="settings-area-workspace-ai">
      <AiProviderSetup
        key={`${view.provider}/${view.model}/${view.keyStored}`}
        allowedPresetIds={OWN_KEY_PROVIDERS}
        disabled={disabled}
        modelRequired={false}
        submitLabel={t("setup.continue")}
        initial={
          configured ? { presetId: view.provider, model: view.model, hasSavedKey: true } : undefined
        }
        onSubmit={async (value) => {
          const keepsKey =
            value.provider === view.provider && view.keyStored && !value.apiKey.trim();
          onChange({
            aiProvider: value.provider as OwnKeyProvider,
            aiModel: value.model || undefined,
            aiKey: keepsKey ? undefined : value.apiKey,
          });
          setEditing(false);
        }}
      />
    </div>
  );
}
