import {
  AI_CONNECTION_KINDS,
  AI_PROVIDER_PRESETS,
  type AiConnectionKind,
} from "@shared/llm-providers.ts";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { apiCall } from "@/api/call";
import { ApiError } from "@/api/client";
import { SectionHeading } from "@/components/cockpit/patterns";
import {
  AiProviderSetup,
  type AiProviderSetupInitial,
  type AiProviderSetupValue,
} from "@/features/ai-access";
import { useI18n } from "@/lib/i18n-context";
import { useAiConnections } from "../hooks/use-ai-connections";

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

type ConnectionForForm = ExistingConnection & {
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
      model: connection.last_test_result?.model,
      protocol: connection.kind,
      hasSavedKey: connection.has_key,
      connectionId: connection.id,
      label: connection.name,
      modelReadOnly: true,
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
    model: connection.last_test_result?.model,
    protocol: connection.kind,
    hasSavedKey: connection.has_key,
    connectionId: connection.id,
    label: connection.name,
    modelReadOnly: true,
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

export function AiConnectionSetup() {
  const { t } = useI18n();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [modelChoices, setModelChoices] = useState<readonly string[] | undefined>();
  const [manualModel, setManualModel] = useState(false);
  const [editing, setEditing] = useState<ConnectionForForm | null>(null);
  const connections = useAiConnections();

  async function save(value: AiProviderSetupValue) {
    setBusy(true);
    setError(null);
    setSaved(false);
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
            ...(value.baseUrl ? { base_url: value.baseUrl } : {}),
            ...(value.apiKey ? { api_key: value.apiKey } : {}),
            ...(value.model ? { verify_model: value.model } : {}),
            ...(value.model ? {} : { discover_model: true }),
          },
        });
      }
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
      {connections.data?.items.length ? (
        <section className="grid gap-2" aria-labelledby="settings-ai-existing-connections-title">
          <SectionHeading
            id="settings-ai-existing-connections-title"
            className="text-sm font-medium"
          >
            {t("settings.ai.connections.existing")}
          </SectionHeading>
          <ul
            className="overflow-hidden rounded-xl border p-1"
            data-testid="settings-ai-existing-connections"
          >
            {connections.data.items.map((connection) => (
              <li key={connection.id} className="border-b last:border-b-0">
                <button
                  type="button"
                  className="flex min-h-13 w-full items-center rounded-lg px-3 py-2 text-left text-sm font-medium hover:bg-muted"
                  data-testid={`settings-ai-connection-${connection.id}`}
                  onClick={() => setEditing(connection)}
                >
                  {connection.name}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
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
      {saved ? (
        <p className="text-sm text-muted-foreground" role="status">
          {t("settings.aiConnectionSaved")}
        </p>
      ) : null}
    </div>
  );
}
