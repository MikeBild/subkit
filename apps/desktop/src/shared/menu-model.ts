import { type Locale, t } from "./i18n.ts";
import type { ProfileSummary } from "./ipc.ts";
import type { MenuUpdateItem } from "./tray-model.ts";

export type MenuRole =
  | "about"
  | "hide"
  | "hideOthers"
  | "unhide"
  | "editMenu"
  | "windowMenu"
  | "reload"
  | "resetZoom"
  | "zoomIn"
  | "zoomOut"
  | "togglefullscreen"
  | "toggleDevTools";

export type MenuAction = "settings" | "addServer" | "reportProblem" | "checkUpdates" | "quit";

export type MenuEntry =
  | { kind: "separator" }
  | { kind: "role"; role: MenuRole; label?: string }
  | {
      kind: "action";
      action: MenuAction;
      label: string;
      accelerator?: string;
      enabled?: boolean;
    }
  | { kind: "profile"; id: string; label: string; checked: boolean }
  | { kind: "submenu"; label: string; help?: boolean; items: MenuEntry[] };

export interface MenuModel {
  locale: Locale;
  appName: string;
  mac: boolean;
  packaged: boolean;
  profiles: ProfileSummary[];
  update: MenuUpdateItem | null;
}

const SEPARATOR: MenuEntry = { kind: "separator" };

export function appMenu(model: MenuModel): MenuEntry[] {
  const { locale, mac } = model;
  const settings: MenuEntry = {
    kind: "action",
    action: "settings",
    label: t(locale, "menu.settings"),
    accelerator: "CmdOrCtrl+,",
  };
  const quit: MenuEntry = {
    kind: "action",
    action: "quit",
    label: t(locale, "tray.quit"),
    accelerator: "CmdOrCtrl+Q",
  };
  const report: MenuEntry = {
    kind: "action",
    action: "reportProblem",
    label: t(locale, "menu.reportProblem"),
  };
  const appItems: MenuEntry[] = [
    { kind: "role", role: "about", label: t(locale, "menu.about") },
    SEPARATOR,
    settings,
    report,
    SEPARATOR,
    { kind: "role", role: "hide" },
    { kind: "role", role: "hideOthers" },
    { kind: "role", role: "unhide" },
    SEPARATOR,
    quit,
  ];
  const servers: MenuEntry = {
    kind: "submenu",
    label: t(locale, "menu.servers"),
    items: [
      ...model.profiles.map(
        (profile): MenuEntry => ({
          kind: "profile",
          id: profile.id,
          label: profile.label,
          checked: profile.active,
        }),
      ),
      ...(model.profiles.length > 0 ? [SEPARATOR] : []),
      {
        kind: "action",
        action: "addServer",
        label: t(locale, "menu.addServer"),
        accelerator: "CmdOrCtrl+N",
      },
      ...(mac ? [] : [SEPARATOR, settings, quit]),
    ],
  };
  const view: MenuEntry = {
    kind: "submenu",
    label: t(locale, "menu.view"),
    items: [
      { kind: "role", role: "reload", label: t(locale, "menu.reload") },
      SEPARATOR,
      { kind: "role", role: "resetZoom" },
      { kind: "role", role: "zoomIn" },
      { kind: "role", role: "zoomOut" },
      SEPARATOR,
      { kind: "role", role: "togglefullscreen" },
      ...(model.packaged ? [] : [{ kind: "role", role: "toggleDevTools" } satisfies MenuEntry]),
    ],
  };
  const help: MenuEntry = {
    kind: "submenu",
    label: t(locale, "menu.help"),
    help: true,
    items: [
      report,
      ...(model.update
        ? [
            {
              kind: "action",
              action: "checkUpdates",
              label: model.update.label,
              enabled: model.update.enabled,
            } satisfies MenuEntry,
          ]
        : []),
    ],
  };
  return [
    ...(mac
      ? [{ kind: "submenu", label: model.appName, items: appItems } satisfies MenuEntry]
      : []),
    servers,
    { kind: "role", role: "editMenu", label: t(locale, "menu.edit") },
    view,
    { kind: "role", role: "windowMenu", label: t(locale, "menu.window") },
    help,
  ];
}

function labelsOf(entry: MenuEntry): string[] {
  switch (entry.kind) {
    case "separator":
      return [];
    case "role":
      return entry.label ? [entry.label] : [];
    case "action":
    case "profile":
      return [entry.label];
    case "submenu":
      return [entry.label, ...menuLabels(entry.items)];
  }
}

export function menuLabels(entries: readonly MenuEntry[]): string[] {
  return entries.flatMap(labelsOf);
}
