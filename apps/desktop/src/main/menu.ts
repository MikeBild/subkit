import { app, Menu, type MenuItemConstructorOptions } from "electron";
import { aboutPanel } from "../shared/app-identity.ts";
import type { Locale } from "../shared/i18n.ts";
import type { ProfileSummary } from "../shared/ipc.ts";
import { appMenu, type MenuAction, type MenuEntry } from "../shared/menu-model.ts";
import type { MenuUpdateItem } from "../shared/tray-model.ts";

export interface MenuModel {
  locale: Locale;
  profiles: ProfileSummary[];
  update: MenuUpdateItem | null;
}

export type MenuActions = Record<MenuAction, () => void> & {
  openProfile(id: string): void;
};

function template(entry: MenuEntry, actions: MenuActions): MenuItemConstructorOptions {
  switch (entry.kind) {
    case "separator":
      return { type: "separator" };
    case "role":
      return entry.label ? { role: entry.role, label: entry.label } : { role: entry.role };
    case "action":
      return {
        label: entry.label,
        click: actions[entry.action],
        ...(entry.accelerator ? { accelerator: entry.accelerator } : {}),
        ...(entry.enabled === undefined ? {} : { enabled: entry.enabled }),
      };
    case "profile":
      return {
        label: entry.label,
        type: "radio",
        checked: entry.checked,
        click: () => actions.openProfile(entry.id),
      };
    case "submenu":
      return {
        label: entry.label,
        ...(entry.help ? { role: "help" as const } : {}),
        submenu: entry.items.map((item) => template(item, actions)),
      };
  }
}

export function applyMenu(model: MenuModel, actions: MenuActions): void {
  const mac = process.platform === "darwin";
  if (mac) app.setAboutPanelOptions(aboutPanel(model.locale, app.name, app.getVersion()));
  const entries = appMenu({ ...model, appName: app.name, mac, packaged: app.isPackaged });
  Menu.setApplicationMenu(Menu.buildFromTemplate(entries.map((entry) => template(entry, actions))));
}
