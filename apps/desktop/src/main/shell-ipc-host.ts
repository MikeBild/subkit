import { desktopSettingsPatch } from "../shared/ipc.ts";
import { findProfile } from "../shared/profiles.ts";
import { connectShown } from "../shared/shell-session.ts";
import { diagnosticsBundle } from "./diagnostics.ts";
import { openNotificationSettings } from "./notification-settings.ts";
import { checkAddress, checkInvite } from "./server-checks.ts";
import type { ShellCore } from "./shell-core.ts";
import type { ShellIpcHost } from "./shell-ipc.ts";

export function shellIpcHost(core: ShellCore): ShellIpcHost {
  const { device, presenter, profiles, settings, windows } = core;
  return {
    connectWindow: () => windows.connect(),
    cockpit: () => {
      const window = windows.cockpitWindow();
      const id = windows.cockpitProfileId();
      return window && id ? { window, profile: findProfile(core.store.data, id) } : null;
    },
    connectState: () => presenter.connectState(),
    checkServer: async (address) => (await checkAddress(address)).result,
    signIn: (address) => profiles.signIn(address),
    cancelLogin: () => core.login.cancel(),
    openProfile: (id, href) => {
      core.state = connectShown(core.state, core.state.view);
      profiles.activate(id, href);
    },
    removeServer: (id) => profiles.removeServer(id),
    checkPermissions: async () => {
      await device.permissionsChecked();
      core.render();
    },
    openPermissionSettings: async (key) => {
      await device.permissions.open(key);
      await device.permissionsChecked();
      core.render();
    },
    openNotificationSettings: () => openNotificationSettings(),
    restartApp: () => {
      if (device.permissions.relaunch()) core.quit();
    },
    showView: (view) => {
      if (view === "settings") void core.pause.loadHours();
      core.state = { ...core.state, view };
      core.render();
    },
    checkUpdates: () => core.updates.check(),
    reportProblem: () => core.report.open(),
    openLiveView: () => core.open(device.live.chatHref()),
    live: (origin) => device.live.cockpit(origin),
    liveImage: (origin) => device.live.cockpitImage(origin),
    liveFrameWanted: (origin) => device.live.cockpitFrame(origin),
    liveStop: (origin, session) => device.live.cockpitStop(origin, session),
    liveInput: (origin, session, input) => device.live.cockpitInput(origin, session, input),
    liveHandBack: (origin, session) => device.live.cockpitHandBack(origin, session),
    submitReport: (input) => core.report.submit(input),
    saveDiagnostics: () => core.report.save(),
    updateSettings: (input) => settings.change(input),
    chooseWorkspace: (tenantId) => profiles.chooseWorkspace(tenantId),
    answerNotifications: (allow) => settings.answerNotifications(allow),
    answerDiagnostics: (share) => settings.answerDiagnostics(share),
    checkInvite: (link) => checkInvite(link),
    joinInvite: (link) => profiles.joinInvite(link),
    recheckServer: () => core.feed.checkCompatibility(),
    desktopSettings: () => settings.view(),
    updateDesktopSettings: (patch) => settings.change({ ...desktopSettingsPatch(patch) }),
    runUpdateAction: () => core.updates.runAction(),
    diagnostics: async (profile) => diagnosticsBundle(await profiles.diagnosticsContext(profile)),
    copyDiagnostics: () => profiles.copyDiagnostics(),
    copyText: (text) => profiles.copyText(text),
    openLogs: () => profiles.openLogs(),
    cockpitStatus: () => presenter.cockpitStatus(),
    captureForCockpit: () => windows.captureForCockpit(),
    feedbackListening: (senderId, listening) => windows.feedbackListening(senderId, listening),
    sessionEnded: () => core.feed.refresh(),
    setLocale: (locale) => settings.setLocale(locale),
    allowances: device.local.allowances,
    signOutSites: () => device.signOutSites(),
    registerWorkspaceIpc: (handle) => core.localWorkspace.registerIpc(handle),
  };
}
