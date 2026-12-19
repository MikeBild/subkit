import { parseAppUrl } from "./app-url.ts";
import type { Locale, Messages } from "./i18n.ts";
import type { LiveSnapshot } from "./local/live-view-model.ts";

export const LIVE_PAGE = "live.html";
export const LIVE_URL = `subkit-app://shell/${LIVE_PAGE}`;
export const STOP_ACCELERATOR = "CommandOrControl+Shift+Escape";

export function isLiveUrl(raw: string): boolean {
  return parseAppUrl(raw)?.pathname === `/${LIVE_PAGE}`;
}

export const LIVE_CHANNELS = {
  getState: "live:get-state",
  state: "live:state",
  stop: "live:stop",
} as const;

export interface LiveWindowState {
  locale: Locale;
  dark: boolean;
  messages: Messages;
  live: LiveSnapshot;
}

export interface LiveBridge {
  getState(): Promise<LiveWindowState | null>;
  onState(listener: (state: LiveWindowState) => void): void;
  stop(): Promise<void>;
}
