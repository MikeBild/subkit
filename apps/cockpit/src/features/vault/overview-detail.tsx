import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { apiCall } from "@/api/call";
import { type OverviewItem, VAULT_KEY } from "@/api/vault";
import { absolute, settingsHref } from "@/app/links";
import { TextField } from "@/components/cockpit/form-field";
import {
  Button,
  ConfirmDialog,
  dialogFailure,
  type Fact,
  FactList,
  FormDialog,
  RecordSheet,
  useConfirmTarget,
} from "@/components/cockpit/patterns";
import { shownInCockpit } from "@/features/settings";
import { reportFailure } from "@/lib/action-failure";
import { formatDateTime, formatRelativeTime, type Locale } from "@/lib/i18n";
import { type I18nValue, useI18n } from "@/lib/i18n-context";
import { overviewName, SOURCE_LABEL } from "./model/overview";
import { VAULT_SCOPE_LABEL } from "./model/vault";

export function scopeLabel(scope: OverviewItem["scope"]) {
  return scope === "instance" ? "settings.scope.global" : VAULT_SCOPE_LABEL[scope];
}

export function usageLabel(item: OverviewItem, locale: Locale, t: I18nValue["t"]) {
  if (item.last_used_at)
    return t("vault.lastUsed", { when: formatRelativeTime(locale, item.last_used_at) });
  return t(
    item.source === "ai_connection" || item.source === "outbound_connection"
      ? "vault.neverUsed"
      : "vault.usageUnknown",
  );
}

export function lifecycleFacts(
  item: OverviewItem | undefined,
  locale: Locale,
  t: I18nValue["t"],
): Fact[] {
  const facts: Fact[] = [];
  if (!item) return facts;
  if (item.expires_at)
    facts.push({
      label: t("apiAccess.column.expires"),
      value: formatDateTime(locale, item.expires_at),
    });
  if (item.auto_renew !== null)
    facts.push({
      label: t("vault.autoRenew"),
      value: t(item.auto_renew ? "common.yes" : "common.no"),
    });
  if (item.last_refreshed_at)
    facts.push({
      label: t("vault.refreshed"),
      value: formatDateTime(locale, item.last_refreshed_at),
    });
  if (item.refresh_failed_at)
    facts.push({
      label: t("vault.refreshFailed"),
      value: formatDateTime(locale, item.refresh_failed_at),
    });
  return facts;
}

export function ManagedDetail({
  item,
  permissions,
  onClose,
}: {
  item: OverviewItem;
  permissions: readonly string[];
  onClose(): void;
}) {
  const { t, locale } = useI18n();
  const client = useQueryClient();
  const [replacing, setReplacing] = useState(false);
  const [key, setKey] = useState("");
  const [failure, setFailure] = useState<unknown>(null);
  const confirm = useConfirmTarget<boolean>();
  const aiKey = item.source === "ai_connection";
  const outbound = item.source === "outbound_connection";
  const canEdit = aiKey
    ? permissions.includes("settings:write") && permissions.includes("identity:write")
    : outbound
      ? permissions.includes("connection:write")
      : item.source === "chat_workspace" && permissions.includes("chat_workspace:write");
  const path = { id: item.id };
  const change = useMutation({
    mutationFn: async (replacement: string | null) => {
      if (aiKey)
        await apiCall("patch", "/v1/settings/ai/connections/{id}", {
          path,
          body: { api_key: replacement },
        });
      else if (outbound) await apiCall("delete", "/v1/connections/{id}", { path });
      else if (item.source === "chat_workspace")
        await apiCall("delete", "/v1/chat/workspaces/{id}", { path });
    },
    retry: false,
    gcTime: 0,
    meta: { sensitive: true },
    onError: (err) => {
      change.reset();
      if (replacing) setFailure(err);
      else reportFailure(t("vault.error.generic"), err);
    },
    onSuccess: async (_result, replacement) => {
      change.reset();
      confirm.close();
      setReplacing(false);
      toast.success(
        t(
          replacement !== null
            ? "vault.rotated"
            : aiKey
              ? "vault.deleted"
              : "connections.disconnected",
          { name: item.name },
        ),
      );
      if (replacement === null) onClose();
      await client.invalidateQueries({ queryKey: VAULT_KEY });
      if (outbound) await client.invalidateQueries({ queryKey: ["admin", "connections"] });
    },
  });
  const renew = useMutation({
    mutationFn: () => apiCall("post", "/v1/connections/{id}/renew", { path }),
    onSuccess: (result) => window.location.assign(result.authorization_url),
    onError: (err) => reportFailure(t("connectorCredentials.renewFailed"), err),
  });
  const facts: Fact[] = [
    { label: t("vault.source"), value: t(SOURCE_LABEL[item.source]) },
    { label: t("vault.detail.scope"), value: t(scopeLabel(item.scope)) },
    {
      label: t("vault.detail.lastUsed"),
      value: item.last_used_at
        ? formatDateTime(locale, item.last_used_at)
        : usageLabel(item, locale, t),
    },
    ...lifecycleFacts(item, locale, t),
  ];
  const setting = item.source === "ai_setting" || item.source === "channel_setting";
  const removeLabel = t(aiKey ? "vault.removeKey" : "connections.disconnect");
  return (
    <>
      <RecordSheet
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        title={<span className="font-mono">{overviewName(item, t)}</span>}
        subtitle={t(SOURCE_LABEL[item.source])}
        testId="vault-managed-sheet"
      >
        <div className="grid gap-6">
          <FactList items={facts} testId="vault-managed-facts" />
          {item.source === "device" && (
            <a
              data-testid="vault-open-device-settings"
              href={absolute(settingsHref(null, { area: "devices" }))}
              className="text-sm font-medium underline-offset-2 hover:underline"
            >
              {t("settings.area.devices.title")} →
            </a>
          )}
          {setting && item.scope === "instance" && shownInCockpit(item.id) && (
            <a
              data-testid="vault-open-setting"
              href={absolute(settingsHref(item.id))}
              className="text-sm font-medium underline-offset-2 hover:underline"
            >
              {t("settings.all.title")} →
            </a>
          )}
          {canEdit && (
            <div className="flex flex-wrap gap-2">
              {aiKey && (
                <Button
                  variant="outline"
                  size="sm"
                  data-testid="vault-replace-key"
                  onClick={() => {
                    setFailure(null);
                    setReplacing(true);
                  }}
                >
                  {t("settings.ai.key.replace")}
                </Button>
              )}
              {outbound && (
                <Button
                  variant="outline"
                  size="sm"
                  data-testid="vault-renew-connection"
                  onClick={() => renew.mutate()}
                  pending={renew.isPending}
                >
                  {t("connectorCredentials.renew")}
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                data-testid="vault-confirm-remove"
                onClick={() => confirm.ask(true)}
              >
                {removeLabel}
              </Button>
            </div>
          )}
        </div>
      </RecordSheet>
      {replacing && (
        <FormDialog
          open
          title={t("vault.rotate.title", { name: item.name })}
          description={t("settings.ai.key.security")}
          onOpenChange={(open) => {
            if (!open && !change.isPending) {
              setKey("");
              setReplacing(false);
            }
          }}
          onSubmit={() => {
            if (key.trim()) {
              setFailure(null);
              change.mutate(key);
              setKey("");
            }
          }}
          submit={{
            label: t("settings.ai.key.replace"),
            disabled: !key.trim(),
            pending: change.isPending,
          }}
          error={failure ? dialogFailure(t("vault.error.generic"), failure) : null}
          testId="vault-managed-replace"
        >
          <TextField
            id="vault-managed-key"
            label={t("vault.field.token")}
            type="password"
            value={key}
            onChange={setKey}
            required
          />
        </FormDialog>
      )}
      {confirm.target && (
        <ConfirmDialog
          {...confirm.dialog({ locked: change.isPending })}
          object={item.name}
          verb={removeLabel}
          consequence={t(
            aiKey
              ? "vault.removeKeyNote"
              : outbound
                ? "vault.disconnectAccountNote"
                : "vault.disconnectChatNote",
          )}
          destructive
          pending={change.isPending}
          onConfirm={() => change.mutate(null)}
          testId="vault-managed-remove"
        />
      )}
    </>
  );
}
