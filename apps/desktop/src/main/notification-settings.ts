import { shell } from "electron";
import { appLog } from "./app-log.ts";

export const NOTIFICATION_SETTINGS_URL =
  "x-apple.systempreferences:com.apple.Notifications-Settings.extension";

export async function openNotificationSettings(platform = process.platform): Promise<void> {
  if (platform !== "darwin") return;
  await shell
    .openExternal(NOTIFICATION_SETTINGS_URL)
    .catch(() => appLog.warn("notifications.settings_failed", {}));
}
