import { badgeLabel, type VaultApproval } from "./attention.ts";
import { clockLabel, type Locale, t } from "./i18n.ts";
import type { Mute } from "./quiet-hours.ts";

export type Connection = "signed-out" | "connecting" | "online" | "offline" | "expired" | "revoked";

export interface TrayModel {
  locale: Locale;
  count: number;
  connection: Connection;
  mute: Mute | null;
  quickCapture: string | null;
  /** Quick notes captured offline that wait to be sent. */
  waiting: number;
}

export interface MenuUpdateItem {
  label: string;
  enabled: boolean;
}

export const TRAY_ACTIONS = [
  "open",
  "inbox",
  "quickCapture",
  "reportProblem",
  "pause",
  "resume",
  "settings",
  "quit",
] as const;

export type TrayAction = (typeof TRAY_ACTIONS)[number];

export type TrayMenuItem =
  | { kind: "separator" }
  | { kind: "info"; label: string }
  | {
      kind: "item";
      action: TrayAction;
      label: string;
      sublabel?: string;
      enabled: boolean;
      accelerator?: string;
    };

export const INBOX_PATH = "/intake";

export function inboxHref(approval: VaultApproval | null | undefined): string {
  return approval?.href ?? INBOX_PATH;
}

function connected(connection: Connection): boolean {
  return connection === "online" || connection === "connecting";
}

function canCapture(connection: Connection): boolean {
  return connection !== "expired" && connection !== "revoked" && connection !== "signed-out";
}

export function waitingLabel(locale: Locale, count: number): string {
  return count === 1 ? t(locale, "tray.waiting.one") : t(locale, "tray.waiting.many", { count });
}

export function trayStatus(model: Pick<TrayModel, "locale" | "connection" | "count">): string {
  const { locale, connection, count } = model;
  if (connection === "offline") return t(locale, "tray.status.offline");
  if (connection === "signed-out") return t(locale, "tray.status.signedOut");
  if (connection === "expired" || connection === "revoked")
    return t(locale, "tray.status.reconnect");
  return count > 0 ? t(locale, "tray.inbox", { count }) : t(locale, "tray.inbox.none");
}

export function muteLabel(locale: Locale, mute: Mute): string {
  const paused = mute.reason === "paused";
  if (!mute.until) return t(locale, paused ? "tray.paused" : "tray.quiet");
  const time = clockLabel(locale, mute.until);
  return t(locale, paused ? "tray.pausedUntil" : "tray.quietUntil", { time });
}

export function trayTooltip(appName: string, model: TrayModel): string {
  const status = trayStatus(model);
  return model.mute
    ? `${appName} – ${status} · ${muteLabel(model.locale, model.mute)}`
    : `${appName} – ${status}`;
}

export function trayTitle(model: Pick<TrayModel, "connection" | "count">): string {
  return connected(model.connection) ? badgeLabel(model.count) : "";
}

export function trayMenu(model: TrayModel): TrayMenuItem[] {
  const { locale, mute } = model;
  const live = connected(model.connection);
  const paused = mute?.reason === "paused";
  return [
    { kind: "item", action: "open", label: t(locale, "tray.open"), enabled: true },
    { kind: "item", action: "inbox", label: trayStatus(model), enabled: live },
    ...(model.quickCapture
      ? [
          {
            kind: "item" as const,
            action: "quickCapture" as const,
            label: t(locale, "tray.quickCapture"),
            enabled: canCapture(model.connection),
            accelerator: model.quickCapture,
          },
        ]
      : []),
    ...(model.waiting > 0
      ? [{ kind: "info" as const, label: waitingLabel(locale, model.waiting) }]
      : []),
    { kind: "separator" },
    {
      kind: "item",
      action: "reportProblem",
      label: t(locale, "menu.reportProblem"),
      enabled: true,
    },
    {
      kind: "item",
      action: paused ? "resume" : "pause",
      label: t(locale, paused ? "tray.resume" : "tray.pause"),
      ...(mute ? { sublabel: muteLabel(locale, mute) } : {}),
      enabled: true,
    },
    { kind: "item", action: "settings", label: t(locale, "menu.settings"), enabled: true },
    { kind: "separator" },
    { kind: "item", action: "quit", label: t(locale, "tray.quit"), enabled: true },
  ];
}

export function quickCaptureAccelerator(platform: string): string {
  return platform === "darwin" ? "Alt+Space" : "Control+Alt+Space";
}

export const TRAY_TEMPLATE_POINTS = 18;
export const TRAY_COLOR_POINTS = 24;

export function trayImage(platform: string): {
  file: "trayTemplate.png" | "icon.png";
  template: boolean;
  size: number;
} {
  return platform === "darwin"
    ? { file: "trayTemplate.png", template: true, size: TRAY_TEMPLATE_POINTS }
    : { file: "icon.png", template: false, size: TRAY_COLOR_POINTS };
}
