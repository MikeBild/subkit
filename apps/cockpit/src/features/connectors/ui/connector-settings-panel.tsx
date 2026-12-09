import { useNavigate } from "@tanstack/react-router";
import { SettingsRow } from "@ui/molecules/settings-row";
import { SettingsSection } from "@ui/organisms/settings-section";
import { absolute, settingsHref } from "@/app/links";
import { useSession } from "@/app/session";
import { Button } from "@/components/cockpit/patterns/controls";
import { settingLabel, settingUnit, settingValueText } from "@/features/settings";
import { useI18n } from "@/lib/i18n-context";
import { useConnectorSettings } from "../hooks/use-connector-settings";

export interface ConnectorSettingView {
  path: string;
  value?: unknown;
}

export function ConnectorSettingsView({
  items,
  href,
  onChange,
}: {
  items: readonly ConnectorSettingView[];
  href: string;
  onChange?: (() => void) | undefined;
}) {
  const { t } = useI18n();
  if (items.length === 0) return null;
  return (
    <SettingsSection
      id="connector-settings"
      title={t("settings.question.connections.connectors")}
      description={t("settings.question.connections.connectorsHelp")}
      className="mt-8"
      actions={
        <Button asChild variant="outline" size="sm">
          <a
            href={absolute(href)}
            data-testid="connector-settings-change"
            onClick={(event) => {
              if (!onChange || event.button !== 0 || event.metaKey || event.ctrlKey) return;
              event.preventDefault();
              onChange();
            }}
          >
            {t("settings.all.title")}
          </a>
        </Button>
      }
    >
      {items.map((item) => {
        const unit = settingUnit(item.path);
        return (
          <SettingsRow
            key={item.path}
            rawLabel
            label={<span className="text-sm font-medium">{settingLabel(item.path, t).text}</span>}
            testId={`connector-setting-${item.path}`}
          >
            <span className="text-sm tabular-nums text-muted-foreground">
              {settingValueText(item.value, t)}
              {unit && typeof item.value === "number" ? ` ${t(unit)}` : ""}
            </span>
          </SettingsRow>
        );
      })}
    </SettingsSection>
  );
}

export function ConnectorSettingsPanel() {
  const navigate = useNavigate();
  const { permissions } = useSession();
  const readable =
    permissions.includes("settings:read:global") || permissions.includes("settings:write:global");
  const items = useConnectorSettings(readable);
  const href = settingsHref(null, { section: "connectors" });
  return (
    <ConnectorSettingsView items={items} href={href} onChange={() => void navigate({ to: href })} />
  );
}
