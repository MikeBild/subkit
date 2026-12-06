import { describe, expect, test } from "bun:test";
import { t } from "./i18n.ts";
import { appMenu, type MenuEntry, type MenuModel, menuLabels } from "./menu-model.ts";

const base: MenuModel = {
  locale: "de",
  appName: "SubKit",
  mac: true,
  packaged: true,
  profiles: [
    {
      id: "p1",
      label: "work.example",
      serverOrigin: "https://work.example",
      signedIn: true,
      active: true,
    },
  ],
  update: { label: "Nach Updates suchen", enabled: true },
};

const submenu = (entries: MenuEntry[], label: string) =>
  entries.find(
    (entry): entry is Extract<MenuEntry, { kind: "submenu" }> =>
      entry.kind === "submenu" && entry.label === label,
  );

describe("app menu", () => {
  test("has the app, servers, edit, view, window and help menus on macOS", () => {
    const top = appMenu(base).map((entry) =>
      entry.kind === "role" ? entry.role : entry.kind === "submenu" ? entry.label : entry.kind,
    );
    expect(top).toEqual(["SubKit", "Server", "editMenu", "Darstellung", "windowMenu", "Hilfe"]);
  });

  test("offers no Create skill and no live view, which live in the chat and the settings", () => {
    for (const locale of ["de", "en"] as const) {
      const labels = menuLabels(appMenu({ ...base, locale }));
      expect(labels.some((label) => /skill|live/i.test(label))).toBe(false);
    }
  });

  test("Report a problem sits in the app menu and in Help, in both languages", () => {
    const de = appMenu(base);
    expect(menuLabels(submenu(de, "SubKit")?.items ?? [])).toContain("Problem melden …");
    expect(menuLabels(submenu(de, "Hilfe")?.items ?? [])).toEqual([
      "Problem melden …",
      "Nach Updates suchen",
    ]);
    const en = appMenu({ ...base, locale: "en", update: null });
    expect(menuLabels(submenu(en, "Help")?.items ?? [])).toEqual(["Report a problem…"]);
  });

  test("lists the servers as a choice and puts settings and quit there off macOS", () => {
    const servers = submenu(appMenu({ ...base, mac: false }), "Server")?.items ?? [];
    expect(servers[0]).toEqual({
      kind: "profile",
      id: "p1",
      label: "work.example",
      checked: true,
    });
    expect(menuLabels(servers)).toEqual([
      "work.example",
      t("de", "menu.addServer"),
      t("de", "menu.settings"),
      t("de", "tray.quit"),
    ]);
    expect(submenu(appMenu({ ...base, mac: false }), "SubKit")).toBeUndefined();
  });

  test("developer tools appear only in unpackaged builds", () => {
    const tools = (packaged: boolean) =>
      (submenu(appMenu({ ...base, packaged }), "Darstellung")?.items ?? []).some(
        (entry) => entry.kind === "role" && entry.role === "toggleDevTools",
      );
    expect(tools(true)).toBe(false);
    expect(tools(false)).toBe(true);
  });
});
