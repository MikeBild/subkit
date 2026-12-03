import { useMutation, useQueryClient } from "@tanstack/react-query";
import { IconTile } from "@ui/atoms/icon-tile";
import { Bot, Plus, RefreshCw } from "lucide-react";
import { type ReactNode, useState } from "react";
import {
  type AiSetup,
  type AiSetupConnection,
  type AiSetupTarget,
  aiSetupKey,
  readAiSetup,
  sameTarget,
  writeAiSelection,
} from "@/api/ai-setup";
import { apiCall } from "@/api/call";
import { ApiError } from "@/api/client";
import { absolute, settingsHref } from "@/app/links";
import { useSession } from "@/app/session";
import { Button, CollapsibleSection, ConfirmDialog, Switch } from "@/components/cockpit/patterns";
import type { TranslationKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import { useAiConnections } from "../hooks/use-ai-connections";
import { useAiSetup } from "../hooks/use-ai-setup";
import { AiConnectionForm, type ConnectionForForm } from "./ai-connection-setup";
import { ModelCombobox, modelMillionLine } from "./model-combobox";
import { Question } from "./settings-guided";

const STATUS_TONE: Readonly<Record<AiSetupConnection["status"], string>> = {
  ok: "bg-emerald-500",
  key_rejected: "bg-red-500",
  unreachable: "bg-amber-500",
  unsupported: "bg-muted-foreground",
  policy_refused: "bg-red-500",
};

function ProviderCard({
  connection,
  inUse,
  canWrite,
  onReplace,
}: {
  connection: AiSetupConnection;
  inUse: boolean;
  canWrite: boolean;
  onReplace(): void;
}) {
  const { t } = useI18n();
  const client = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const remove = useMutation({
    mutationFn: () =>
      apiCall("delete", "/v1/settings/ai/connections/{id}", { path: { id: connection.id } }),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: ["ai-setup"] }),
        client.invalidateQueries({ queryKey: ["admin", "settings"] }),
      ]),
    onError: (caught) =>
      setError(caught instanceof ApiError ? caught.message : t("aiSetup.model.saveFailed")),
  });
  return (
    <li
      className="flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2.5"
      data-testid={`ai-setup-provider-${connection.id}`}
    >
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="text-sm font-medium">{connection.name}</span>
        <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <span
            aria-hidden="true"
            className={`size-2 rounded-full ${STATUS_TONE[connection.status]}`}
          />
          {t(`aiSetup.status.${connection.status}` as TranslationKey)}
        </span>
        {error ? (
          <span role="alert" className="text-xs text-destructive">
            {error}
          </span>
        ) : null}
      </span>
      {canWrite ? (
        <span className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onReplace}
            data-testid={`ai-setup-replace-${connection.id}`}
          >
            {t("aiSetup.providers.replaceKey")}
          </Button>
          {inUse ? null : (
            <ConfirmDialog
              title={t("aiSetup.providers.removeConfirm", { name: connection.name })}
              consequence={t("aiSetup.providers.removeConfirm", { name: connection.name })}
              confirmLabel={t("aiSetup.providers.remove")}
              destructive
              pending={remove.isPending}
              onConfirm={async () => {
                await remove.mutateAsync();
              }}
              testId={`ai-setup-remove-${connection.id}`}
              trigger={
                <Button type="button" variant="ghost" size="sm">
                  {t("aiSetup.providers.remove")}
                </Button>
              }
            />
          )}
        </span>
      ) : null}
    </li>
  );
}

function ProvidersSection({ setup, canWrite }: { setup: AiSetup | undefined; canWrite: boolean }) {
  const { t } = useI18n();
  const connections = useAiConnections();
  const [form, setForm] = useState<{ editing: ConnectionForForm | null } | null>(null);
  const items = setup?.connections ?? [];
  const chosen = [setup?.selection.primary, setup?.selection.fallback].filter(Boolean);
  const open = form ?? (canWrite && setup && items.length === 0 ? { editing: null } : null);
  return (
    <Question
      title={t("aiSetup.providers.title")}
      help={items.length ? undefined : t("aiSetup.providers.empty")}
      testId="ai-setup-providers"
      aside={
        canWrite && items.length && !form ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setForm({ editing: null })}
            data-testid="ai-setup-add-provider"
          >
            <Plus aria-hidden="true" className="size-4" />
            {t("aiSetup.providers.add")}
          </Button>
        ) : null
      }
    >
      {items.length ? (
        <ul className="grid gap-2">
          {items.map((connection) => (
            <ProviderCard
              key={connection.id}
              connection={connection}
              canWrite={canWrite}
              inUse={chosen.some((target) => target?.connection_id === connection.id)}
              onReplace={() =>
                setForm({
                  editing:
                    connections.data?.items.find((item) => item.id === connection.id) ?? null,
                })
              }
            />
          ))}
        </ul>
      ) : null}
      {open ? (
        <div className="grid gap-3 rounded-lg border bg-muted/30 p-4">
          <AiConnectionForm editing={open.editing} onSaved={() => setForm(null)} />
          {form && items.length ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="justify-self-start"
              onClick={() => setForm(null)}
            >
              {t("aiSetup.providers.cancel")}
            </Button>
          ) : null}
        </div>
      ) : null}
      <CollapsibleSection label={t("aiSetup.subscription.title")} testId="ai-setup-subscription">
        <p className="text-sm text-muted-foreground">{t("aiSetup.subscription.text")}</p>
      </CollapsibleSection>
    </Question>
  );
}

function useSelection() {
  const { tenant } = useSession();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (next: { primary: AiSetupTarget; fallback: AiSetupTarget | null }) =>
      writeAiSelection(next.primary, next.fallback),
    onSuccess: (data) => {
      client.setQueryData(aiSetupKey(tenant.id), data);
      return client.invalidateQueries({ queryKey: ["admin", "settings"] });
    },
  });
}

function ModelSection({
  setup,
  canWrite,
  priceAction,
}: {
  setup: AiSetup | undefined;
  canWrite: boolean;
  priceAction?: ReactNode;
}) {
  const { t, locale } = useI18n();
  const { tenant } = useSession();
  const client = useQueryClient();
  const save = useSelection();
  const [reloading, setReloading] = useState(false);
  const primary = setup?.selection.primary ?? null;
  const fallback = setup?.selection.fallback ?? null;
  const models = setup?.models ?? [];
  const chosen = primary ? models.find((model) => sameTarget(model, primary)) : undefined;
  const million = chosen ? modelMillionLine(chosen, locale, t) : null;
  const waiting = !setup?.connections.length;
  async function reload() {
    setReloading(true);
    try {
      client.setQueryData(aiSetupKey(tenant.id), await readAiSetup(true));
    } finally {
      setReloading(false);
    }
  }
  return (
    <Question
      title={t("aiSetup.model.title")}
      help={waiting ? t("aiSetup.model.waiting") : t("aiSetup.model.help")}
      testId="ai-setup-model"
      aside={
        waiting ? null : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={reloading}
            onClick={reload}
            data-testid="ai-setup-reload"
          >
            <RefreshCw aria-hidden="true" className="size-4" />
            {t("aiSetup.model.reload")}
          </Button>
        )
      }
    >
      {waiting ? null : (
        <ModelCombobox
          models={models}
          connections={setup?.connections ?? []}
          value={primary}
          disabled={!canWrite || save.isPending}
          onChange={(next) =>
            save.mutate({
              primary: next,
              fallback: sameTarget(next, fallback) ? null : fallback,
            })
          }
          testId="ai-setup-primary"
          label={t("aiSetup.model.title")}
        />
      )}
      {million ? <p className="text-xs text-muted-foreground">{million}</p> : null}
      {(setup?.connections ?? [])
        .filter((connection) => connection.status === "unsupported")
        .map((connection) => (
          <p key={connection.id} className="text-xs text-muted-foreground">
            {t("aiSetup.model.customHint", { provider: connection.label })}
          </p>
        ))}
      {chosen && !chosen.price && priceAction ? priceAction : null}
      {setup?.selection.role_overrides.length ? (
        <p className="text-xs text-muted-foreground" data-testid="ai-setup-overrides">
          {t("aiSetup.model.overrides")}
        </p>
      ) : null}
      {save.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {t("aiSetup.model.saveFailed")}
        </p>
      ) : save.isSuccess ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t("aiSetup.model.saved")}
        </p>
      ) : null}
      <CollapsibleSection label={t("aiSetup.tokens.what")} testId="ai-setup-tokens">
        <p className="text-sm text-muted-foreground">{t("aiSetup.tokens.explain")}</p>
      </CollapsibleSection>
    </Question>
  );
}

function FallbackSection({ setup, canWrite }: { setup: AiSetup | undefined; canWrite: boolean }) {
  const { t } = useI18n();
  const save = useSelection();
  const primary = setup?.selection.primary ?? null;
  const fallback = setup?.selection.fallback ?? null;
  const [wanted, setWanted] = useState<boolean | null>(null);
  const on = wanted ?? fallback !== null;
  if (!setup || !primary) return null;
  const others = setup.models.filter((model) => !sameTarget(model, primary));
  const otherProvider = setup.connections.some(
    (connection) => connection.id !== primary.connection_id && connection.status === "ok",
  );
  return (
    <Question
      title={t("aiSetup.fallback.title")}
      help={t("aiSetup.fallback.help")}
      testId="ai-setup-fallback"
      aside={
        <Switch
          checked={on}
          disabled={!canWrite || save.isPending}
          aria-label={t("aiSetup.fallback.toggle")}
          onCheckedChange={(checked) => {
            setWanted(checked);
            if (!checked && fallback) save.mutate({ primary, fallback: null });
          }}
          data-testid="ai-setup-fallback-toggle"
        />
      }
    >
      {on ? (
        <ModelCombobox
          models={others}
          connections={setup.connections}
          value={fallback}
          disabled={!canWrite || save.isPending}
          onChange={(next) => save.mutate({ primary, fallback: next })}
          testId="ai-setup-fallback-model"
          label={t("aiSetup.fallback.toggle")}
        />
      ) : null}
      {!otherProvider ? (
        <p className="text-xs text-muted-foreground">{t("aiSetup.fallback.single")}</p>
      ) : null}
    </Question>
  );
}

export function AiPage({
  canWrite,
  budget,
  advanced,
  priceAction,
}: {
  canWrite: boolean;
  budget?: ReactNode;
  advanced?: ReactNode;
  priceAction?: ReactNode;
}) {
  const { t } = useI18n();
  const setup = useAiSetup();
  return (
    <div className="grid gap-5" data-testid="ai-setup">
      <p className="text-sm text-muted-foreground">{t("aiSetup.intro")}</p>
      <ProvidersSection setup={setup.data} canWrite={canWrite} />
      <ModelSection setup={setup.data} canWrite={canWrite} priceAction={priceAction} />
      <FallbackSection setup={setup.data} canWrite={canWrite} />
      {budget ? (
        <Question
          title={t("aiSetup.budget.title")}
          help={t("aiSetup.budget.help")}
          testId="ai-setup-budget"
        >
          {budget}
        </Question>
      ) : null}
      {advanced ? (
        <CollapsibleSection label={t("aiSetup.advanced")} testId="ai-setup-advanced">
          <p className="text-sm text-muted-foreground">{t("aiSetup.advanced.help")}</p>
          <div className="mt-4 grid gap-5">{advanced}</div>
        </CollapsibleSection>
      ) : null}
    </div>
  );
}

function wholeMoney(amount: number, currency: string, locale: string): string {
  try {
    return new Intl.NumberFormat(locale === "de" ? "de-DE" : "en-US", {
      style: "currency",
      currency,
      maximumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    }).format(amount);
  } catch {
    return `${amount} ${currency}`;
  }
}

export function AiSetupRow() {
  const { t, locale } = useI18n();
  const setup = useAiSetup();
  const data = setup.data;
  const primary = data?.selection.primary ?? null;
  const model = primary ? data?.models.find((entry) => sameTarget(entry, primary)) : undefined;
  const provider = primary
    ? data?.connections.find((connection) => connection.id === primary.connection_id)?.label
    : undefined;
  const limit = data?.budget?.limit_usd ?? null;
  const parts = [
    primary
      ? t("aiSetup.row.value", { model: model?.name ?? primary.model, provider: provider ?? "" })
      : t("aiSetup.row.none"),
    limit !== null && data?.budget
      ? t("aiSetup.row.budget", {
          amount: wholeMoney(limit, data.budget.currency, locale),
        })
      : null,
  ].filter((part): part is string => part !== null);
  return (
    <div className="py-3" data-testid="settings-question-setup-ai">
      <div className="flex items-center gap-3">
        <IconTile icon={Bot} size="md" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{t("aiSetup.row.question")}</p>
          <p className="truncate text-sm" data-testid="settings-setup-value-ai">
            {parts.join(" · ")}
          </p>
          <p className="text-xs text-muted-foreground">{t("aiSetup.row.hint")}</p>
        </div>
        <Button asChild size="sm" variant="outline">
          <a
            href={absolute(settingsHref(null, { area: "ai" }))}
            data-testid="settings-setup-change-ai"
          >
            {t("aiSetup.row.action")}
          </a>
        </Button>
      </div>
    </div>
  );
}
