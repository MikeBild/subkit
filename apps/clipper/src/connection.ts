import { type ClipperSession, refreshSession, revokeSession } from "./browser-login.ts";
import { loadSettings, type SettingsStorage, saveSettings, sessionCredential } from "./clipper.ts";
import type { Settings } from "./types.ts";

export const connectionLock = "subkit-clipper-connection";

export function loadConnection(storage: SettingsStorage): Promise<Settings> {
  return navigator.locks.request(connectionLock, async () => {
    const settings = await loadSettings(storage);
    const session = await sessionCredential(storage);
    if (
      !session ||
      typeof session === "string" ||
      !("accessToken" in session) ||
      session.engineUrl !== settings.engineUrl ||
      session.expiresAt > Date.now() + 30_000
    )
      return settings;
    const next = await refreshSession(session);
    await saveSettings(storage, settings, next);
    return { ...settings, apiKey: next.accessToken };
  });
}

export function changeConnection(
  storage: SettingsStorage,
  settings: Settings,
  session?: ClipperSession,
): Promise<boolean> {
  return navigator.locks.request(connectionLock, async () => {
    const previous = await sessionCredential(storage);
    await saveSettings(storage, settings, session);
    if (previous && typeof previous !== "string" && "refreshToken" in previous)
      return revokeSession(previous).then(
        () => true,
        () => false,
      );
    return true;
  });
}
