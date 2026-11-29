import { AI_CONNECTION_KINDS, type AiConnectionKind } from "@shared/llm-providers.ts";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { apiCall } from "@/api/call";
import { ApiError } from "@/api/client";
import { AiProviderSetup, type AiProviderSetupValue } from "@/features/ai-access";
import { useI18n } from "@/lib/i18n-context";

function kindFor(value: string): AiConnectionKind {
  const kind = AI_CONNECTION_KINDS.find((candidate) => candidate === value);
  if (!kind) throw new Error("Unknown AI connection type");
  return kind;
}

export function nextConnectionName(
  value: AiProviderSetupValue,
  existing: readonly { name: string }[],
) {
  const used = new Set(existing.map((connection) => connection.name.toLowerCase()));
  if (!used.has(value.label.toLowerCase())) return value.label;
  for (let number = 2; ; number += 1) {
    const candidate = `${value.label} ${number}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
}

function modelSelection(error: unknown) {
  if (!(error instanceof ApiError) || error.code !== "ai_connection_model_selection_required")
    return null;
  const models = Array.isArray(error.details?.models)
    ? error.details.models.filter((model): model is string => typeof model === "string")
    : [];
  return { models, manual: error.details?.manual_model === true };
}

export function AiConnectionSetup() {
  const { t } = useI18n();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [modelChoices, setModelChoices] = useState<readonly string[] | undefined>();
  const [manualModel, setManualModel] = useState(false);

  async function save(value: AiProviderSetupValue) {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const existing = await apiCall("get", "/v1/settings/ai/connections", {});
      await apiCall("post", "/v1/settings/ai/connections", {
        body: {
          name: nextConnectionName(value, existing.items),
          kind: kindFor(value.provider),
          ...(value.baseUrl ? { base_url: value.baseUrl } : {}),
          ...(value.apiKey ? { api_key: value.apiKey } : {}),
          ...(value.model ? { verify_model: value.model } : {}),
          ...(value.model ? {} : { discover_model: true }),
        },
      });
      await Promise.all([
        client.invalidateQueries({ queryKey: ["admin", "settings"] }),
        client.invalidateQueries({ queryKey: ["attention"] }),
      ]);
      setSaved(true);
    } catch (caught) {
      const selection = modelSelection(caught);
      if (selection) {
        setModelChoices(selection.models);
        setManualModel(selection.manual);
      }
      setError(caught instanceof ApiError ? caught.message : t("settings.aiConnectionSaveFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-3" data-testid="settings-ai-connection-setup">
      <AiProviderSetup
        onSubmit={save}
        busy={busy}
        error={error}
        modelChoices={modelChoices}
        forceModel={manualModel || modelChoices?.length !== undefined}
        submitLabel={t("common.save")}
      />
      {saved ? (
        <p className="text-sm text-muted-foreground" role="status">
          {t("settings.aiConnectionSaved")}
        </p>
      ) : null}
    </div>
  );
}
