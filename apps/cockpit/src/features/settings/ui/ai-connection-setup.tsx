import {
  AI_CONNECTION_KINDS,
  AI_PROVIDER_PRESETS,
  type AiConnectionKind,
  isAiProviderPresetId,
} from "@shared/llm-providers.ts";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { apiCall } from "@/api/call";
import { ApiError } from "@/api/client";
import {
  AiProviderSetup,
  type AiProviderSetupInitial,
  type AiProviderSetupValue,
} from "@/features/ai-access";
import { useI18n } from "@/lib/i18n-context";
import { useAiConnections } from "../hooks/use-ai-connections";
import { type ModelCheckFailure, modelCheckFailure } from "../model/model-check";
import { ModelCheckNotice } from "./model-check-notice";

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

type ExistingConnection = { id: string; kind: AiConnectionKind; name: string };

export function existingConnectionFor(
  value: AiProviderSetupValue,
  existing: readonly ExistingConnection[],
) {
  const kind = kindFor(value.provider);
  const matching = existing.filter(
    (connection) =>
      connection.kind === kind &&
      connection.name.localeCompare(value.label, undefined, {
        sensitivity: "accent",
      }) === 0,
  );
  return matching.length === 1 ? matching[0] : undefined;
}

export type ConnectionForForm = ExistingConnection & {
  base_url: string | null;
  has_key: boolean;
  last_test_result: { model: string } | null;
};

export function existingConnectionInitials(
  connections: readonly ConnectionForForm[],
): Readonly<Record<string, AiProviderSetupInitial>> {
  const initials: Record<string, AiProviderSetupInitial> = {};
  for (const preset of AI_PROVIDER_PRESETS) {
    const matching = connections.filter(
      (connection) =>
        connection.kind === preset.kind &&
        connection.name.localeCompare(preset.label, undefined, {
          sensitivity: "accent",
        }) === 0,
    );
    if (matching.length !== 1) continue;
    const [connection] = matching;
    if (!connection) continue;
    initials[preset.id] = {
      presetId: preset.id,
      baseUrl: connection.base_url ?? "",
      protocol: connection.kind,
      hasSavedKey: connection.has_key,
      connectionId: connection.id,
      label: connection.name,
    };
  }
  return initials;
}

export function existingConnectionInitial(
  connection: ConnectionForForm,
): AiProviderSetupInitial | null {
  const preset =
    AI_PROVIDER_PRESETS.find(
      (candidate) => candidate.kind === connection.kind && candidate.label === connection.name,
    ) ??
    AI_PROVIDER_PRESETS.find(
      (candidate) =>
        candidate.kind === connection.kind &&
        (candidate.id === "other-openai" || candidate.id === "other-anthropic"),
    ) ??
    AI_PROVIDER_PRESETS.find((candidate) => candidate.kind === connection.kind);
  if (!preset) return null;
  return {
    presetId: preset.id,
    baseUrl: connection.base_url ?? "",
    protocol: connection.kind,
    hasSavedKey: connection.has_key,
    connectionId: connection.id,
    label: connection.name,
  };
}

function modelSelection(error: unknown) {
  if (!(error instanceof ApiError) || error.code !== "ai_connection_model_selection_required")
    return null;
  const models = Array.isArray(error.details?.models)
    ? error.details.models.filter((model): model is string => typeof model === "string")
    : [];
  return { models, manual: error.details?.manual_model === true };
}

export function AiConnectionForm({
  editing,
  onSaved,
}: {
  editing: ConnectionForForm | null;
  onSaved(): void;
}) {
  const { t } = useI18n();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modelChoices, setModelChoices] = useState<readonly string[] | undefined>();
  const [manualModel, setManualModel] = useState(false);
  const [checkFailure, setCheckFailure] = useState<{
    failure: ModelCheckFailure;
    value: AiProviderSetupValue;
  } | null>(null);
  const connections = useAiConnections();

  async function save(
    value: AiProviderSetupValue,
    options: { switched_from?: string; unchecked?: boolean } = {},
  ) {
    setBusy(true);
    setError(null);
    setCheckFailure(null);
    try {
      const existing = await apiCall("get", "/v1/settings/ai/connections", {});
      const matching = value.connectionId
        ? existing.items.find((connection) => connection.id === value.connectionId)
        : existingConnectionFor(value, existing.items);
      if (matching) {
        await apiCall("patch", "/v1/settings/ai/connections/{id}", {
          path: { id: matching.id },
          body: {
            base_url: value.baseUrl || null,
            ...(value.apiKey ? { api_key: value.apiKey } : {}),
          },
        });
      } else {
        await apiCall("post", "/v1/settings/ai/connections", {
          body: {
            name: nextConnectionName(value, existing.items),
            kind: kindFor(value.provider),
            ...(isAiProviderPresetId(value.presetId) ? { preset_id: value.presetId } : {}),
            ...(value.baseUrl ? { base_url: value.baseUrl } : {}),
            ...(value.apiKey ? { api_key: value.apiKey } : {}),
            ...(options.unchecked
              ? {}
              : value.model
                ? { verify_model: value.model }
                : { discover_model: true }),
            ...(options.switched_from ? { switched_from: options.switched_from } : {}),
          },
        });
      }
      await Promise.all([
        client.invalidateQueries({ queryKey: ["admin", "settings"] }),
        client.invalidateQueries({ queryKey: ["attention"] }),
        client.invalidateQueries({ queryKey: ["ai-setup"] }),
      ]);
      onSaved();
    } catch (caught) {
      const failure = modelCheckFailure(caught);
      if (failure) {
        setCheckFailure({ failure, value });
        return;
      }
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
        key={editing?.id ?? "new"}
        onSubmit={save}
        busy={busy}
        error={error}
        modelChoices={modelChoices}
        forceModel={manualModel || modelChoices?.length !== undefined}
        initial={editing ? (existingConnectionInitial(editing) ?? undefined) : undefined}
        initialByPreset={
          editing ? undefined : existingConnectionInitials(connections.data?.items ?? [])
        }
        submitLabel={t("common.save")}
      />
      {checkFailure ? (
        <ModelCheckNotice
          failure={checkFailure.failure}
          busy={busy}
          onSwitch={(model) =>
            save(
              { ...checkFailure.value, model },
              checkFailure.value.model ? { switched_from: checkFailure.value.model } : {},
            )
          }
          onContinue={() => save(checkFailure.value, { unchecked: true })}
          testId="settings-ai-connection-check"
        />
      ) : null}
    </div>
  );
}
