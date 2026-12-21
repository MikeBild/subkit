import { hostname } from "node:os";
import type { TakeoverFrame } from "@shared/device/takeover.ts";
import { app, globalShortcut, type WebContents } from "electron";
import { DEFAULT_SERVER } from "../shared/app-identity.ts";
import { badgeLabel } from "../shared/attention.ts";
import { dictionary, t } from "../shared/i18n.ts";
import { COCKPIT_CHANNELS, CONNECT_CHANNELS, type ConnectState } from "../shared/ipc.ts";
import { platformCapabilities } from "../shared/platform-capabilities.ts";
import { activeProfile, findProfile, isSignedIn, notificationsOn } from "../shared/profiles.ts";
import { deviceLabel } from "../shared/server-contract.ts";
import { profileSummaries } from "../shared/shell-session.ts";
import { type ShellStatus, shellStatus } from "../shared/status-model.ts";
import { quickCaptureAccelerator } from "../shared/tray-model.ts";
import { applyMenu } from "./menu.ts";
import type { ShellCore } from "./shell-core.ts";
import type { TrayController } from "./tray.ts";
import { setBadge } from "./windows.ts";

export class ShellPresenter {
  tray: TrayController | null = null;
  private shortcut: string | null = null;

  constructor(private readonly core: ShellCore) {}

  connectState(): ConnectState {
    const { core } = this;
    const { settings } = core.store.data;
    const locale = core.locale();
    const { view, login, notice, signedIn, onboarding } = core.state;
    return {
      appVersion: app.getVersion(),
      deviceLabel: deviceLabel(hostname()),
      locale,
      messages: dictionary(locale),
      view,
      profiles: profileSummaries(core.store.data),
      settings: {
        locale: settings.locale,
        launchAtLogin: core.settings.launchAtLogin(),
        quietHours: core.pause.quietHours(),
        notifications: notificationsOn(settings),
        shareDiagnostics: settings.shareDiagnostics,
      },
      login,
      notice,
      signedIn,
      onboarding,
      update: core.updates.current,
      permissions: core.device.permissions.view(),
      local: core.localWorkspace.view(),
      platform: platformCapabilities(process.platform, process.arch),
      defaultServer: DEFAULT_SERVER,
      liveActive: core.device.liveShown(),
      report: core.report.view(),
    };
  }

  cockpitStatus(): ShellStatus {
    const { core } = this;
    return shellStatus(
      core.state.connection,
      core.updates.current,
      core.locale(),
      core.state.tooOld,
    );
  }

  render(): void {
    const { core } = this;
    const locale = core.locale();
    const { count, connection } = core.state;
    const capture = isSignedIn(activeProfile(core.store.data))
      ? quickCaptureAccelerator(process.platform)
      : null;
    this.syncShortcut(capture);
    const update = core.updates.menuItem(locale);
    this.tray?.render({
      locale,
      count,
      connection,
      mute: core.pause.mute(),
      quickCapture: capture,
      waiting: core.shellUi.waiting(),
    });
    applyMenu(
      { locale, profiles: profileSummaries(core.store.data), update },
      {
        settings: () => core.showConnect("settings"),
        addServer: () => core.showConnect("connect"),
        openProfile: (id) => core.profiles.activate(id),
        reportProblem: () => void core.profiles.reportProblem(),
        checkUpdates: () => void core.updates.check(),
        quit: () => core.quit(),
      },
    );
    setBadge(badgeLabel(count), t(locale, "tray.inbox", { count }), core.windows.all());
    const connect = core.windows.connect();
    if (connect && !connect.isDestroyed())
      connect.webContents.send(CONNECT_CHANNELS.state, this.connectState());
    const cockpit = core.windows.cockpitWindow();
    if (cockpit && !cockpit.isDestroyed()) {
      cockpit.webContents.send(COCKPIT_CHANNELS.statusChanged, this.cockpitStatus());
      cockpit.webContents.send(COCKPIT_CHANNELS.desktopSettingsChanged, core.settings.view());
    }
    core.shellUi.refresh();
    core.device.live.refresh();
  }

  sendLive(): void {
    const cockpit = this.liveCockpit();
    cockpit?.contents.send(
      COCKPIT_CHANNELS.liveChanged,
      this.core.device.live.cockpit(cockpit.origin),
    );
  }

  sendTakeoverFrame(origin: string, session: string, frame: TakeoverFrame): void {
    const cockpit = this.liveCockpit();
    if (cockpit?.origin === origin)
      cockpit.contents.send(COCKPIT_CHANNELS.liveFrame, session, frame);
  }

  private liveCockpit(): { contents: WebContents; origin: string } | null {
    const { core } = this;
    const window = core.windows.cockpitWindow();
    const id = core.windows.cockpitProfileId();
    const profile = id === null ? null : findProfile(core.store.data, id);
    return window && !window.isDestroyed() && profile
      ? { contents: window.webContents, origin: profile.serverOrigin }
      : null;
  }

  stop(): void {
    globalShortcut.unregisterAll();
    this.shortcut = null;
  }

  private syncShortcut(wanted: string | null): void {
    if (wanted === this.shortcut) return;
    if (this.shortcut) globalShortcut.unregister(this.shortcut);
    this.shortcut = null;
    if (!wanted) return;
    try {
      if (globalShortcut.register(wanted, () => this.core.shellUi.openCapture()))
        this.shortcut = wanted;
      else this.core.record("shortcut", new Error(`${wanted} is taken`));
    } catch (error) {
      this.core.record("shortcut", error);
    }
  }
}
