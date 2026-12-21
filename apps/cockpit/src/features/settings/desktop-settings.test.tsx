import { describe, expect, test } from "bun:test";
import { LaunchAtLoginRow, PrivacyPanel, UpdatesPanel } from "./desktop-settings";
import {
  type DesktopSettings,
  desktopSettingsBridgeOf,
  parseDesktopSettings,
} from "./desktop-settings-model";
import { render } from "./model/settings-fixtures";
import { appNotificationSwitch, NotificationOffer } from "./notification-offer";

const settings: DesktopSettings = {
  appVersion: "11.2.0",
  launchAtLogin: true,
  launchAtLoginAvailable: true,
  shareDiagnostics: false,
  notifications: true,
  notificationsAsked: true,
  update: {
    line: "SubKit Desktop 11.2.0 ist aktuell.",
    progress: null,
    action: { label: "Nach Updates suchen", primary: false, enabled: true },
  },
};
const control = { settings, change: () => {}, runUpdate: () => {} };

describe("desktop settings from the bridge", () => {
  test("reads only known fields and clamps the progress", () => {
    expect(
      parseDesktopSettings({
        ...settings,
        token: "secret",
        update: { line: "x", progress: 140, action: null },
      }),
    ).toEqual({ ...settings, update: { line: "x", progress: 100, action: null } });
    expect(parseDesktopSettings(null)).toBeNull();
    expect(parseDesktopSettings({ notifications: false })?.notifications).toBe(false);
    expect(parseDesktopSettings({})?.notifications).toBe(true);
  });

  test("a web browser or an older desktop has no settings bridge", () => {
    expect(desktopSettingsBridgeOf(undefined)).toBeNull();
    expect(desktopSettingsBridgeOf({ diagnostics: () => null })).toBeNull();
    expect(
      desktopSettingsBridgeOf({
        desktopSettings: async () => settings,
        updateDesktopSettings: async () => {},
        runUpdateAction: async () => {},
      }),
    ).not.toBeNull();
  });
});

describe("the question about notifications", () => {
  const unanswered = { ...settings, notifications: false, notificationsAsked: false };

  test("appears once in a new installation and offers both answers", () => {
    const html = render(<NotificationOffer control={{ ...control, settings: unanswered }} />);
    expect(html).toContain('data-testid="notification-offer-on"');
    expect(html).toContain('data-testid="notification-offer-later"');
  });

  test("stays away after an answer, in a browser and with an older desktop app", () => {
    expect(render(<NotificationOffer control={control} />)).toBe("");
    expect(render(<NotificationOffer control={null} />)).toBe("");
    expect(parseDesktopSettings({ notifications: false })?.notificationsAsked).toBe(true);
    expect(parseDesktopSettings({ notificationsAsked: false })?.notificationsAsked).toBe(false);
  });
});

describe("desktop rows and areas", () => {
  test("open at login shows only where the system can do it", () => {
    expect(render(<LaunchAtLoginRow control={control} />)).toContain("Beim Anmelden öffnen");
    expect(render(<LaunchAtLoginRow control={null} />)).toBe("");
    expect(
      render(
        <LaunchAtLoginRow
          control={{ ...control, settings: { ...settings, launchAtLoginAvailable: false } }}
        />,
      ),
    ).toBe("");
  });

  test("updates show the version, the state and one action", () => {
    const html = render(<UpdatesPanel control={control} />);
    expect(html).toContain("11.2.0");
    expect(html).toContain("SubKit Desktop 11.2.0 ist aktuell.");
    expect(html).toContain('data-testid="settings-updates-action"');
  });

  test("privacy holds the diagnostics consent, off by default", () => {
    const html = render(<PrivacyPanel control={control} />);
    expect(html).toContain("Diagnosedaten an Fehlerberichte anhängen");
    expect(html).toMatch(
      /data-state="unchecked"[^>]*data-testid="settings-desktop-diagnostics-switch"/,
    );
  });
});

describe("the switch for the app notifications", () => {
  test("shows the app setting and changes it through the bridge", () => {
    const changes: unknown[] = [];
    const app = appNotificationSwitch({ ...control, change: (patch) => changes.push(patch) });
    expect(app?.checked).toBe(true);
    app?.toggle(false);
    expect(changes).toEqual([{ notifications: false }]);
  });

  test("a web browser keeps the push switch", () => {
    expect(appNotificationSwitch(null)).toBeNull();
  });
});
