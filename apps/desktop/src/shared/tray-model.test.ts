import { describe, expect, test } from "bun:test";
import {
  INBOX_PATH,
  inboxHref,
  quickCaptureAccelerator,
  TRAY_ACTIONS,
  type TrayMenuItem,
  type TrayModel,
  trayImage,
  trayMenu,
  trayStatus,
  trayTitle,
  trayTooltip,
} from "./tray-model.ts";

const base: TrayModel = {
  locale: "de",
  count: 0,
  connection: "online",
  mute: null,
  quickCapture: "Alt+Space",
  waiting: 0,
};

const at = (hour: number, minute: number) => new Date(2026, 10, 21, hour, minute, 0, 0);

const actions = (items: TrayMenuItem[]) =>
  items.map((item) => (item.kind === "item" ? item.action : item.kind === "info" ? "i" : "-"));
const labels = (items: TrayMenuItem[]) =>
  items.map((item) => (item.kind === "separator" ? "-" : item.label));
const item = (items: TrayMenuItem[], action: string) =>
  items.find((entry) => entry.kind === "item" && entry.action === action) as Extract<
    TrayMenuItem,
    { kind: "item" }
  >;

describe("tray status and tooltip", () => {
  test("names the inbox count while connected and the connection state otherwise", () => {
    expect(trayStatus({ ...base, count: 3 })).toBe("Eingang (3)");
    expect(trayStatus(base)).toBe("Eingang");
    expect(trayStatus({ ...base, connection: "offline", count: 3 })).toBe(
      "Keine Verbindung zum Server",
    );
    expect(trayStatus({ ...base, connection: "signed-out" })).toBe("Nicht angemeldet");
    expect(trayStatus({ ...base, connection: "revoked", locale: "en" })).toBe("Sign in again…");
  });

  test("the tooltip carries the app name, the status and until when banners are off", () => {
    expect(trayTooltip("SubKit", { ...base, count: 2 })).toBe("SubKit – Eingang (2)");
    expect(
      trayTooltip("SubKit Dev", {
        ...base,
        locale: "en",
        count: 1,
        mute: { reason: "paused", until: at(14, 30) },
      }),
    ).toBe("SubKit Dev – Inbox (1) · Paused until 02:30 PM");
  });

  test("the menu bar shows the count only while it is current", () => {
    expect(trayTitle({ connection: "online", count: 4 })).toBe("4");
    expect(trayTitle({ connection: "online", count: 0 })).toBe("");
    expect(trayTitle({ connection: "online", count: 250 })).toBe("99+");
    expect(trayTitle({ connection: "offline", count: 4 })).toBe("");
    expect(trayTitle({ connection: "expired", count: 4 })).toBe("");
  });
});

describe("tray menu", () => {
  test("holds only open, inbox, quick note, report, pause, settings and quit", () => {
    expect(actions(trayMenu(base))).toEqual([
      "open",
      "inbox",
      "quickCapture",
      "-",
      "reportProblem",
      "pause",
      "settings",
      "-",
      "quit",
    ]);
    expect(new Set(actions(trayMenu(base)).filter((action) => action !== "-"))).toEqual(
      new Set(TRAY_ACTIONS.filter((action) => action !== "resume")),
    );
  });

  test("reads the same entries in German and English", () => {
    expect(labels(trayMenu({ ...base, count: 2 }))).toEqual([
      "SubKit öffnen",
      "Eingang (2)",
      "Schnellnotiz …",
      "-",
      "Problem melden …",
      "1 Stunde pausieren",
      "Einstellungen …",
      "-",
      "SubKit beenden",
    ]);
    expect(labels(trayMenu({ ...base, locale: "en", count: 2 }))).toEqual([
      "Open SubKit",
      "Inbox (2)",
      "Quick note …",
      "-",
      "Report a problem…",
      "Pause for 1 hour",
      "Settings…",
      "-",
      "Quit SubKit",
    ]);
  });

  test("quick note carries its shortcut", () => {
    expect(item(trayMenu(base), "quickCapture")).toMatchObject({
      label: "Schnellnotiz …",
      accelerator: "Alt+Space",
      enabled: true,
    });
  });

  test("bug #1621: quick note stays available offline so the capture can wait", () => {
    for (const connection of ["online", "connecting", "offline"] as const)
      expect(item(trayMenu({ ...base, connection }), "quickCapture").enabled).toBe(true);
    for (const connection of ["expired", "revoked"] as const)
      expect(item(trayMenu({ ...base, connection }), "quickCapture").enabled).toBe(false);
  });

  test("bug #1621: the menu bar names notes that wait to be sent", () => {
    expect(actions(trayMenu(base))).not.toContain("i");
    const offline = trayMenu({ ...base, locale: "en", connection: "offline", waiting: 1 });
    expect(actions(offline)).toEqual([
      "open",
      "inbox",
      "quickCapture",
      "i",
      "-",
      "reportProblem",
      "pause",
      "settings",
      "-",
      "quit",
    ]);
    expect(offline[3]).toEqual({ kind: "info", label: "1 note waiting to be sent" });
    expect(labels(trayMenu({ ...base, locale: "en", waiting: 3 }))).toContain(
      "3 notes waiting to be sent",
    );
    expect(labels(trayMenu({ ...base, waiting: 1 }))).toContain("1 Notiz wartet auf das Senden");
    expect(labels(trayMenu({ ...base, waiting: 2 }))).toContain(
      "2 Notizen warten auf das Senden",
    );
  });

  test("the inbox opens only while connected and shows the connection state otherwise", () => {
    expect(item(trayMenu({ ...base, count: 5 }), "inbox")).toMatchObject({
      label: "Eingang (5)",
      enabled: true,
    });
    expect(item(trayMenu({ ...base, connection: "offline" }), "inbox")).toMatchObject({
      label: "Keine Verbindung zum Server",
      enabled: false,
    });
  });

  test("the inbox opens a pending approval first, otherwise the inbox page", () => {
    expect(inboxHref(null)).toBe(INBOX_PATH);
    expect(INBOX_PATH).toBe("/intake");
    expect(inboxHref({ kind: "payment", href: "/vault?approval=1", count: 1 })).toBe(
      "/vault?approval=1",
    );
  });

  test("report a problem, settings and quit stay available without a server", () => {
    const menu = trayMenu({ ...base, connection: "signed-out", quickCapture: null });
    expect(actions(menu)).not.toContain("quickCapture");
    for (const action of ["open", "reportProblem", "settings", "quit"])
      expect(item(menu, action).enabled).toBe(true);
  });

  test("a pause turns into resume and names the time banners come back", () => {
    const menu = trayMenu({ ...base, mute: { reason: "paused", until: at(15, 5) } });
    expect(item(menu, "resume")).toMatchObject({
      label: "Benachrichtigungen fortsetzen",
      sublabel: "Pausiert bis 15:05 Uhr",
    });
    expect(item(menu, "pause")).toBeUndefined();
  });

  test("quiet hours keep the pause item and name their end", () => {
    const menu = trayMenu({ ...base, mute: { reason: "quiet-hours", until: at(7, 0) } });
    expect(item(menu, "pause")).toMatchObject({
      label: "1 Stunde pausieren",
      sublabel: "Ruhezeit bis 07:00 Uhr",
    });
  });

  test("a pause until resumed and open quiet hours name no time", () => {
    expect(
      item(trayMenu({ ...base, mute: { reason: "paused", until: null } }), "resume"),
    ).toMatchObject({
      sublabel: "Pausiert bis zum Fortsetzen",
    });
    expect(
      item(
        trayMenu({ ...base, locale: "en", mute: { reason: "quiet-hours", until: null } }),
        "pause",
      ).sublabel,
    ).toBe("Quiet hours");
  });
});

describe("tray image and shortcut", () => {
  test("macOS gets the monochrome template, other systems the colour icon", () => {
    expect(trayImage("darwin")).toEqual({ file: "trayTemplate.png", template: true, size: 18 });
    expect(trayImage("win32")).toEqual({ file: "icon.png", template: false, size: 24 });
    expect(trayImage("linux").template).toBe(false);
  });

  test("⌥ Space on macOS, Ctrl+Alt+Space where Alt+Space opens the window menu", () => {
    expect(quickCaptureAccelerator("darwin")).toBe("Alt+Space");
    expect(quickCaptureAccelerator("win32")).toBe("Control+Alt+Space");
    expect(quickCaptureAccelerator("linux")).toBe("Control+Alt+Space");
  });
});
