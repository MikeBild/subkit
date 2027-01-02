import { readableModelName } from "@shared/ai-setup.ts";
import { AI_MODEL_ROLES, type AiConnectionKind, type AiModelRole } from "@shared/llm-providers.ts";
import {
  type ModelCapability,
  modelFitsRole,
  roleCapability,
} from "@shared/model-role-capability.ts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KindIcon } from "@ui/atoms/kind-icon";
import type { EntityKind } from "@ui/lib/flow-vocabulary";
import { IconButton } from "@ui/molecules/icon-button";
import { SelectLabel } from "@ui/molecules/select";
import { ChevronDown, ChevronUp, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { apiCall } from "@/api/call";
import { ApiError } from "@/api/client";
import { useSession } from "@/app/session";
import {
  Button,
  Input,
  SectionHeading,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
} from "@/components/cockpit/patterns";
import { aiRoleCopy } from "@/lib/i18n/ai-role-routes";
import { useI18n } from "@/lib/i18n-context";
import { useAiConnections } from "../hooks/use-ai-connections";

const ROLES = AI_MODEL_ROLES;
type Role = AiModelRole;
type ConnectionsResponse = Awaited<
  ReturnType<typeof apiCall<"/v1/settings/ai/connections", "get">>
>;
type Connection = ConnectionsResponse["items"][number];
type Target = { connection_id: string; model: string };

type PilotStatus =
  (typeof aiRoleCopy)["en"]["pilotStatus"] extends Record<infer K, string> ? K : never;

export function roleOptions(operator: boolean): Role[] {
  return ROLES.filter((value) => value !== "pilot" || operator);
}

export const ROLE_ICON = {
  chat: "chat",
  authoring: "doc",
  judge: "check",
  background: "agent",
  summarize: "collected",
  embeddings: "library",
  transcription: "send",
  pilot: "ai",
} as const satisfies Record<Role, EntityKind>;

const CAPABILITY_ORDER: readonly ModelCapability[] = ["chat", "embeddings", "transcription"];

export function roleGroups(
  roles: readonly Role[],
): { capability: ModelCapability; roles: Role[] }[] {
  return CAPABILITY_ORDER.map((capability) => ({
    capability,
    roles: roles.filter((role) => roleCapability(role) === capability),
  })).filter((group) => group.roles.length > 0);
}

export function PilotNotice({ status, locale }: { status: PilotStatus; locale: "de" | "en" }) {
  return (
    <div className="grid gap-1 text-sm" data-testid="ai-role-pilot">
      <p className="text-muted-foreground">{aiRoleCopy[locale].pilotHint}</p>
      <p data-testid="ai-role-pilot-status" data-status={status}>
        {aiRoleCopy[locale].pilotStatus[status]}
      </p>
    </div>
  );
}

export function testedModels(connection: Connection): string[] {
  return connection.last_test_result?.model ? [connection.last_test_result.model] : [];
}

export function modelsForRole(
  role: Role,
  kind: AiConnectionKind | undefined,
  models: readonly string[],
): string[] {
  return kind ? models.filter((model) => modelFitsRole(role, kind, model)) : [...models];
}

export function errorMessage(
  error: unknown,
  locale: "de" | "en",
  action: "load" | "save",
  role?: Role,
) {
  if (error instanceof ApiError && error.code === "ai_role_capability_missing" && role)
    return aiRoleCopy[locale].capabilityMissing(
      aiRoleCopy[locale].roles[role],
      aiRoleCopy[locale].capability[roleCapability(role)],
    );
  if (action === "load") return aiRoleCopy[locale].loadError;
  if (error instanceof ApiError && error.code === "not_found")
    return aiRoleCopy[locale].connectionDeleted;
  if (error instanceof ApiError && error.code === "ai_connection_policy_refused")
    return aiRoleCopy[locale].policyRefused;
  return aiRoleCopy[locale].saveError;
}

export function AiRoleRoutes({
  canWrite,
  disabled = false,
}: {
  canWrite: boolean;
  disabled?: boolean;
}) {
  const { locale } = useI18n();
  const session = useSession();
  const client = useQueryClient();
  const labels = aiRoleCopy[locale].roles;
  const [role, setRole] = useState<Role>("chat");
  const [drafts, setDrafts] = useState<Partial<Record<Role, Target[]>>>({});
  const [connectionId, setConnectionId] = useState("");
  const [model, setModel] = useState("");
  const connections = useAiConnections();
  const routes = useQuery({
    queryKey: ["admin", "settings", "ai-roles", session.tenant.id],
    queryFn: () => apiCall("get", "/v1/settings/ai/roles", {}),
    retry: false,
  });
  const selected = connections.data?.items.find((item) => item.id === connectionId);
  const remoteModels = useQuery({
    queryKey: ["admin", "settings", "ai-connection-models", session.tenant.id, connectionId],
    queryFn: () =>
      apiCall("get", "/v1/settings/ai/connections/{id}/models", { path: { id: connectionId } }),
    enabled: canWrite && Boolean(connectionId),
    retry: false,
  });
  const availableModels = useMemo(
    () =>
      modelsForRole(role, selected?.kind, [
        ...new Set([
          ...(remoteModels.data?.models ?? []),
          ...(selected ? testedModels(selected) : []),
        ]),
      ]),
    [remoteModels.data?.models, selected, role],
  );
  const saved = useMemo(() => {
    const grouped: Partial<Record<Role, Target[]>> = {};
    for (const item of routes.data?.items ?? []) {
      const targets = grouped[item.role] ?? [];
      targets.push({ connection_id: item.connection_id, model: item.model });
      grouped[item.role] = targets;
    }
    return grouped;
  }, [routes.data]);
  const pilot = routes.data?.pilot;
  const visibleRoles = roleOptions(pilot !== undefined);
  const maxTargets = role === "pilot" ? 1 : 3;
  const targets = drafts[role] ?? saved[role] ?? [];
  const connectionsById = new Map((connections.data?.items ?? []).map((item) => [item.id, item]));
  const save = useMutation({
    mutationFn: ({ role, targets }: { role: Role; targets: Target[] }) =>
      apiCall("put", "/v1/settings/ai/roles/{role}", { path: { role }, body: { targets } }),
    onSuccess: async (_result, savedRoute) => {
      setDrafts((current) => {
        const next = { ...current };
        delete next[savedRoute.role];
        return next;
      });
      await client.invalidateQueries({
        queryKey: ["admin", "settings", "ai-roles", session.tenant.id],
      });
    },
  });
  const change = (next: Target[]) => setDrafts((current) => ({ ...current, [role]: next }));
  const duplicate = targets.some(
    (target) => target.connection_id === connectionId && target.model === model,
  );
  const unfit = Boolean(
    selected && model.trim() && !modelFitsRole(role, selected.kind, model.trim()),
  );
  const canAdd = Boolean(
    connectionId && model.trim() && !duplicate && !unfit && targets.length < 3,
  );
  const resetSelection = (value: string) => {
    setConnectionId(value);
    setModel("");
  };

  if (connections.isLoading || routes.isLoading)
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner className="size-4" />
        {aiRoleCopy[locale].loading}
      </div>
    );
  if (connections.isError || routes.isError)
    return (
      <p className="text-sm text-destructive">
        {errorMessage(connections.error ?? routes.error, locale, "load")}
      </p>
    );

  return (
    <section
      className="grid grid-cols-1 gap-4"
      aria-labelledby="ai-roles-title"
      data-testid="settings-ai-role-routes"
    >
      <div>
        <SectionHeading id="ai-roles-title">{aiRoleCopy[locale].title}</SectionHeading>
        <p className="mt-1 text-sm text-muted-foreground">{aiRoleCopy[locale].choose}</p>
      </div>
      {connections.data?.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{aiRoleCopy[locale].setupFirst}</p>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-1 text-sm font-medium">
            <span id="ai-role-label">{aiRoleCopy[locale].task}</span>
            <Select
              value={role}
              onValueChange={(value) => {
                setRole(value as Role);
                resetSelection("");
              }}
              disabled={disabled || save.isPending}
            >
              <SelectTrigger data-testid="ai-role-select" aria-labelledby="ai-role-label">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {roleGroups(visibleRoles).map((group) => (
                  <SelectGroup key={group.capability}>
                    <SelectLabel>{aiRoleCopy[locale].capability[group.capability]}</SelectLabel>
                    {group.roles.map((value) => (
                      <SelectItem data-testid={`ai-role-option-${value}`} key={value} value={value}>
                        <span className="inline-flex items-center gap-2">
                          <KindIcon kind={ROLE_ICON[value]} size="xs" />
                          {labels[value]}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
            <span
              className="text-xs font-normal text-muted-foreground"
              data-testid="ai-role-capability"
            >
              {aiRoleCopy[locale].capabilityLine(
                aiRoleCopy[locale].capability[roleCapability(role)],
              )}
            </span>
          </div>
          {role === "pilot" && pilot ? <PilotNotice status={pilot.status} locale={locale} /> : null}
          <div className="grid grid-cols-1 gap-2 rounded-xl border p-3">
            {targets.length === 0 ? (
              <p className="text-sm text-muted-foreground">{aiRoleCopy[locale].noModel}</p>
            ) : (
              targets.map((target, index) => (
                <RoleTarget
                  key={`${target.connection_id}/${target.model}`}
                  target={target}
                  connection={connectionsById.get(target.connection_id)}
                  index={index}
                  total={targets.length}
                  disabled={!canWrite || disabled || save.isPending}
                  locale={locale}
                  onMove={(to) => {
                    const next = [...targets];
                    const moved = next[index];
                    const displaced = next[to];
                    if (!moved || !displaced) return;
                    next[index] = displaced;
                    next[to] = moved;
                    change(next);
                  }}
                  onRemove={() => change(targets.filter((_, itemIndex) => itemIndex !== index))}
                />
              ))
            )}
          </div>
          {canWrite && targets.length < maxTargets ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
              <Select
                value={connectionId}
                onValueChange={resetSelection}
                disabled={disabled || save.isPending}
              >
                <SelectTrigger
                  data-testid="ai-role-connection-select"
                  aria-label={aiRoleCopy[locale].access}
                >
                  <SelectValue placeholder={aiRoleCopy[locale].access} />
                </SelectTrigger>
                <SelectContent>
                  {connections.data?.items
                    .filter((item) => !item.policy_refusal)
                    .map((item) => (
                      <SelectItem
                        data-testid={`ai-role-connection-${item.id}`}
                        key={item.id}
                        value={item.id}
                      >
                        {item.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
              <div className="grid gap-1">
                <Input
                  aria-label={aiRoleCopy[locale].model}
                  data-testid="ai-role-model"
                  list="ai-role-models"
                  value={model}
                  disabled={disabled || save.isPending || !connectionId}
                  placeholder={aiRoleCopy[locale].modelId}
                  onChange={(event) => setModel(event.target.value)}
                />
                <datalist id="ai-role-models">
                  {availableModels.map((value) => (
                    <option value={value} label={readableModelName(value)} key={value} />
                  ))}
                </datalist>
              </div>
              <Button
                data-testid="ai-role-add"
                type="button"
                variant="secondary"
                disabled={disabled || save.isPending || !canAdd}
                onClick={() =>
                  change([...targets, { connection_id: connectionId, model: model.trim() }])
                }
              >
                <Plus className="size-4" />
                {aiRoleCopy[locale].add}
              </Button>
            </div>
          ) : null}
          {unfit ? (
            <p className="text-sm text-destructive" data-testid="ai-role-model-unfit">
              {aiRoleCopy[locale].modelUnfit}
            </p>
          ) : null}
          {remoteModels.isError && connectionId ? (
            <p className="text-sm text-muted-foreground" data-testid="ai-role-manual-model-help">
              {aiRoleCopy[locale].manualModel}
            </p>
          ) : null}
          {save.isError ? (
            <p role="alert" className="text-sm text-destructive">
              {errorMessage(save.error, locale, "save", save.variables?.role)}
            </p>
          ) : null}
          {canWrite ? (
            <Button
              data-testid="ai-role-save"
              type="button"
              className="justify-self-start"
              disabled={disabled || save.isPending || drafts[role] === undefined}
              onClick={() => save.mutate({ role, targets })}
            >
              {aiRoleCopy[locale].save}
            </Button>
          ) : null}
        </>
      )}
    </section>
  );
}

function RoleTarget({
  target,
  connection,
  index,
  total,
  disabled,
  locale,
  onMove,
  onRemove,
}: {
  target: Target;
  connection?: Connection;
  index: number;
  total: number;
  disabled: boolean;
  locale: "de" | "en";
  onMove(to: number): void;
  onRemove(): void;
}) {
  return (
    <div className="flex items-center gap-3 border-b pb-2 last:border-0 last:pb-0">
      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-muted text-xs font-medium">
        {index + 1}
      </span>
      <span className="min-w-0 flex-1">
        <strong className="block truncate text-sm" title={target.model}>
          {readableModelName(target.model)}
        </strong>
        <small className="block truncate text-muted-foreground">
          <span className="font-mono">{target.model}</span>
          {" · "}
          {connection?.name ?? aiRoleCopy[locale].unavailable}
        </small>
      </span>
      <div className="flex shrink-0 items-center gap-1">
        <IconButton
          label={aiRoleCopy[locale].up}
          data-testid={`ai-role-target-${index}-move-up`}
          disabled={disabled || index === 0}
          onClick={() => onMove(index - 1)}
        >
          <ChevronUp className="size-4" />
        </IconButton>
        <IconButton
          label={aiRoleCopy[locale].down}
          data-testid={`ai-role-target-${index}-move-down`}
          disabled={disabled || index === total - 1}
          onClick={() => onMove(index + 1)}
        >
          <ChevronDown className="size-4" />
        </IconButton>
        <Button
          data-testid={`ai-role-target-${index}-remove`}
          size="xs"
          variant="ghost"
          aria-label={aiRoleCopy[locale].remove}
          disabled={disabled}
          onClick={onRemove}
        >
          {aiRoleCopy[locale].remove}
        </Button>
      </div>
    </div>
  );
}
