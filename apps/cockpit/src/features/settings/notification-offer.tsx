import { Button } from "@/components/cockpit/patterns";
import { StatusStrip } from "@/components/cockpit/patterns/status-strip";
import type { AppNotificationSwitch } from "@/features/pwa";
import { useI18n } from "@/lib/i18n-context";
import { type DesktopSettingsControl, useDesktopSettings } from "./desktop-settings";

export function DesktopNotificationOffer() {
  return <NotificationOffer control={useDesktopSettings()} />;
}

export function appNotificationSwitch(
  control: DesktopSettingsControl | null,
): AppNotificationSwitch | null {
  if (!control) return null;
  return {
    checked: control.settings.notifications,
    toggle: (checked) => control.change({ notifications: checked }),
  };
}

export function useDesktopNotificationSwitch(): AppNotificationSwitch | null {
  return appNotificationSwitch(useDesktopSettings());
}

export function NotificationOffer({ control }: { control: DesktopSettingsControl | null }) {
  const { t } = useI18n();
  if (!control || control.settings.notificationsAsked) return null;
  return (
    <div className="shrink-0 border-b border-border/70 px-4 py-2 sm:px-8">
      <StatusStrip
        tone="info"
        testId="notification-offer"
        line={t("desktop.notify.question")}
        action={
          <span className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => control.change({ notifications: false })}
              data-testid="notification-offer-later"
            >
              {t("desktop.notify.later")}
            </Button>
            <Button
              size="sm"
              onClick={() => control.change({ notifications: true })}
              data-testid="notification-offer-on"
            >
              {t("desktop.notify.on")}
            </Button>
          </span>
        }
      />
    </div>
  );
}
