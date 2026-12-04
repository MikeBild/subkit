import { Label } from "@ui/atoms/label";
import { cn } from "@ui/lib/utils";
import { ChevronRight, Lock } from "lucide-react";
import type { ReactNode } from "react";
import { absolute } from "@/app/links";
import { ContextHelp, SectionHeading, SegmentedControl } from "@/components/cockpit/patterns";
import type { TranslationKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import { catalogModelName, type ModelCatalog } from "../model/settings-catalog";
import {
  type SettingDraftScope,
  type SettingItem,
  settingFieldValue,
  settingValueText,
} from "../model/settings-model";
import { SettingField } from "./settings-rows";

export interface GuidedContext {
  items: readonly SettingItem[];
  globalItems: readonly SettingItem[];
  tenantItems: readonly SettingItem[] | null;
  effectiveItems: readonly SettingItem[];
  drafts: Readonly<Record<string, string>>;
  canWrite: boolean;
  pending: boolean;
  scope: SettingDraftScope;
  scopeAvailable: boolean;
  catalog: ModelCatalog | undefined;
  publicBaseUrl: string;
  setDraft(path: string, text: string): void;
  dropDraft(path: string): void;
  onScope(scope: SettingDraftScope): void;
  navigate(href: string): void;
}

export function providerName(provider: string, t: (key: TranslationKey) => string): string {
  const key = `settings.ai.provider.${provider}` as TranslationKey;
  const text = t(key);
  return text === key ? provider : text;
}

const PROVIDER_PATHS = new Set(["llm.provider", "llm.fallback_provider", "llm.summarize_provider"]);

function guidedValueText(
  path: string,
  value: unknown,
  t: ReturnType<typeof useI18n>["t"],
  catalog: ModelCatalog | undefined,
): string {
  const empty = value === null || value === undefined || value === "";
  if (PROVIDER_PATHS.has(path))
    return empty || typeof value !== "string" ? t("settings.value.notSet") : providerName(value, t);
  if (/(^|\.)(model|fallback_model|summarize_model|suggestion_model)$/.test(path))
    return empty || typeof value !== "string"
      ? t("settings.value.providerDefault")
      : (catalogModelName(catalog, value) ?? value);
  if (empty || (Array.isArray(value) && value.length === 0)) return t("settings.value.notSet");
  return settingValueText(value, t);
}

export function guidedItem(ctx: GuidedContext, path: string): SettingItem | undefined {
  return ctx.items.find((item) => item.path === path);
}

export function guidedText(ctx: GuidedContext, path: string): string {
  const draft = ctx.drafts[path];
  if (draft !== undefined) return draft;
  const item = guidedItem(ctx, path);
  return item ? settingFieldValue(item, undefined) : "";
}

function guidedLocked(item: SettingItem | undefined): boolean {
  return item?.meta.source === "override";
}

export function guidedDisabled(ctx: GuidedContext, item: SettingItem | undefined): boolean {
  return !ctx.canWrite || ctx.pending || !item || guidedLocked(item);
}

function guidedGlobalOnly(ctx: GuidedContext, item: SettingItem | undefined): boolean {
  return ctx.scope === "tenant" && item !== undefined && item.meta.scope !== "tenant";
}

export function guidedIndex(ctx: GuidedContext, path: string): number {
  return ctx.items.findIndex((item) => item.path === path);
}

/**
 * A settings block: a short statement label, optional help behind "?", and an optional
 * visible note. Use `note` only for a consequence the person must know before acting.
 */
export function Question({
  title,
  help,
  note,
  aside,
  testId,
  children,
}: {
  title: string;
  help?: ReactNode;
  note?: ReactNode;
  aside?: ReactNode;
  testId?: string;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <section
      className="grid gap-3 rounded-xl border bg-background p-4 sm:p-5"
      data-slot="settings-question"
      data-testid={testId}
    >
      <div className="grid gap-1">
        <div className="flex items-start justify-between gap-3">
          <span className="flex min-w-0 items-center gap-1">
            <SectionHeading>{title}</SectionHeading>
            {help ? (
              <ContextHelp
                label={`${t("pattern.help")}: ${title}`}
                testId={`${testId ?? "settings-question"}-help`}
              >
                {help}
              </ContextHelp>
            ) : null}
          </span>
          {aside}
        </div>
        {note ? <p className="text-sm text-muted-foreground">{note}</p> : null}
      </div>
      {children}
    </section>
  );
}

/** A SettingsRow label with its help behind "?"; pass it with `rawLabel`. */
export function RowLabel({
  id,
  label,
  help,
  testId,
}: {
  id?: string;
  label: string;
  help?: ReactNode;
  testId: string;
}) {
  const { t } = useI18n();
  return (
    <span className="flex items-center gap-1">
      <Label htmlFor={id}>{label}</Label>
      {help ? (
        <ContextHelp label={`${t("pattern.help")}: ${label}`} testId={`${testId}-help`}>
          {help}
        </ContextHelp>
      ) : null}
    </span>
  );
}

export function LockedNote({ item }: { item: SettingItem | undefined }) {
  const { t } = useI18n();
  if (!guidedLocked(item)) return null;
  return (
    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
      <Lock aria-hidden="true" className="size-3" />
      <ContextHelp
        label={t("settings.meta.environment")}
        testId={`settings-locked-${item?.path ?? "setting"}`}
      >
        {t("settings.locked.environment")}
      </ContextHelp>
      {t("settings.meta.environment")}
    </span>
  );
}

export function OwnValueHint({ ctx, path }: { ctx: GuidedContext; path: string }) {
  const { t } = useI18n();
  if (!ctx.tenantItems) return null;
  const own = ctx.tenantItems.find((item) => item.path === path);
  if (own?.meta.source !== "tenant") return null;
  if (ctx.scope === "tenant") {
    const general = ctx.globalItems.find((item) => item.path === path);
    return (
      <p className="text-xs text-muted-foreground" data-testid={`settings-own-value-${path}`}>
        {t("settings.scope.ownValue", {
          globalValue: guidedValueText(path, general?.value, t, ctx.catalog),
        })}
      </p>
    );
  }
  return (
    <p className="text-xs font-medium" data-testid={`settings-own-value-here-${path}`}>
      {t("settings.scope.ownValueHere", {
        value: guidedValueText(path, own.value, t, ctx.catalog),
      })}
    </p>
  );
}

export function ScopeToggle({ ctx }: { ctx: GuidedContext }) {
  const { t } = useI18n();
  if (!ctx.scopeAvailable) return null;
  return (
    <div className="grid gap-1.5" data-testid="settings-scope">
      <p className="text-xs font-medium text-muted-foreground">{t("settings.scope.question")}</p>
      <SegmentedControl
        value={ctx.scope}
        onValueChange={(next) => {
          if (next === "tenant" || next === "global") ctx.onScope(next);
        }}
        label={t("settings.scope.question")}
        testId="settings-scope-toggle"
        options={[
          { value: "tenant", label: t("settings.scope.tenant"), testId: "settings-scope-tenant" },
          { value: "global", label: t("settings.scope.global"), testId: "settings-scope-global" },
        ]}
      />
      <p className="text-xs text-muted-foreground">
        {t(ctx.scope === "tenant" ? "settings.scope.tenantHelp" : "settings.scope.globalHelp")}
      </p>
    </div>
  );
}

export function GuidedRows({ ctx, paths }: { ctx: GuidedContext; paths: readonly string[] }) {
  const { t } = useI18n();
  const rows = paths.flatMap((path) => {
    const item = guidedItem(ctx, path);
    return item ? [item] : [];
  });
  if (rows.length === 0) return null;
  return (
    <div className="grid gap-2">
      <div className="@container/settings-panel overflow-hidden rounded-lg border">
        {rows.map((item) => (
          <SettingField
            key={item.path}
            item={item}
            index={guidedIndex(ctx, item.path)}
            items={ctx.items}
            draft={ctx.drafts[item.path]}
            disabled={guidedDisabled(ctx, item)}
            resettable={ctx.scope !== "tenant" || item.meta.scope !== "tenant"}
            publicBaseUrl={ctx.publicBaseUrl}
            onDraft={(text) => ctx.setDraft(item.path, text)}
            onDrop={() => ctx.dropDraft(item.path)}
          />
        ))}
      </div>
      {rows.map((item) => (
        <OwnValueHint key={item.path} ctx={ctx} path={item.path} />
      ))}
      {rows.some((item) => guidedGlobalOnly(ctx, item)) ? (
        <p className="text-xs text-muted-foreground" data-testid="settings-rows-global-only">
          {t("settings.scope.globalOnlyRows")}
        </p>
      ) : null}
    </div>
  );
}

export function ExpertLink({
  href,
  label,
  onNavigate,
  className,
  testId,
}: {
  href: string;
  label: string;
  onNavigate(href: string): void;
  className?: string;
  testId: string;
}) {
  return (
    <a
      href={absolute(href)}
      className={cn(
        "inline-flex items-center gap-1 text-sm font-medium underline-offset-2 hover:underline",
        className,
      )}
      data-testid={testId}
      onClick={(event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
          return;
        event.preventDefault();
        onNavigate(href);
      }}
    >
      {label}
      <ChevronRight aria-hidden="true" className="size-4" />
    </a>
  );
}
