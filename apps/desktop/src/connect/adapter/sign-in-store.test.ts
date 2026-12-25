import { describe, expect, test } from "bun:test";
import { dictionary } from "../../shared/i18n.ts";
import type { InviteCheck } from "../../shared/invite-link.ts";
import {
  type CheckResult,
  type ConnectBridge,
  type ConnectState,
  LOCAL_UNAVAILABLE,
} from "../../shared/ipc.ts";
import { NO_ONBOARDING } from "../../shared/onboarding.ts";
import { platformCapabilities } from "../../shared/platform-capabilities.ts";
import { CLOSED_REPORT } from "../../shared/problem-report.ts";
import { createSignInStore } from "./sign-in-store.ts";

const ORIGIN = "https://subkit.example.com";
const LINK = "https://subkit.example.com/cockpit/invite#wf_invite_abcdefgh12345678";
const PREVIEW: InviteCheck = {
  kind: "preview",
  preview: {
    status: "valid",
    origin: ORIGIN,
    workspace: "Harmoniqs",
    invitedBy: "Anna Schmidt",
    emailHint: "m•••@example.com",
    expiresAt: "2026-11-27T12:00:00.000Z",
  },
};

function main(patch: Partial<ConnectState> = {}): ConnectState {
  return {
    appVersion: "11.2.0",
    deviceLabel: "MacBook-Anna",
    locale: "en",
    messages: dictionary("en"),
    view: "connect",
    profiles: [],
    settings: {
      locale: "system",
      launchAtLogin: false,
      quietHours: { enabled: false, start: "22:00", end: "07:00" },
      notifications: true,
      shareDiagnostics: false,
    },
    login: { phase: "idle" },
    notice: null,
    signedIn: null,
    onboarding: NO_ONBOARDING,
    update: { phase: "disabled" },
    permissions: {
      supported: true,
      permissions: { accessibility: false, screen: false, restartPending: false },
      lost: [],
    },
    local: LOCAL_UNAVAILABLE,
    platform: platformCapabilities("darwin", "arm64"),
    defaultServer: null,
    liveActive: false,
    report: CLOSED_REPORT,
    ...patch,
  };
}

const compatible: CheckResult = {
  status: "compatible",
  origin: ORIGIN,
  serverVersion: "11.2.0",
  minAppVersion: null,
  minServerVersion: "11.2.0",
};

function stubBridge(
  answers: {
    check?: () => Promise<CheckResult>;
    login?: () => Promise<CheckResult>;
    join?: () => Promise<CheckResult | null>;
    invite?: () => Promise<InviteCheck>;
    copy?: () => Promise<boolean>;
  } = {},
) {
  const calls: unknown[][] = [];
  let push: (state: ConnectState) => void = () => {};
  const record =
    (name: string) =>
    (...args: unknown[]) => {
      calls.push([name, ...args]);
      return Promise.resolve();
    };
  const bridge: ConnectBridge = {
    getState: () => Promise.resolve(main()),
    checkServer: (address) => {
      calls.push(["checkServer", address]);
      return answers.check?.() ?? Promise.resolve(compatible);
    },
    login: (origin) => {
      calls.push(["login", origin]);
      return answers.login?.() ?? Promise.resolve(compatible);
    },
    cancelLogin: record("cancelLogin") as ConnectBridge["cancelLogin"],
    openProfile: record("openProfile") as ConnectBridge["openProfile"],
    removeProfile: record("removeProfile") as ConnectBridge["removeProfile"],
    updateSettings: record("updateSettings") as ConnectBridge["updateSettings"],
    showView: record("showView") as ConnectBridge["showView"],
    chooseWorkspace: record("chooseWorkspace") as ConnectBridge["chooseWorkspace"],
    answerNotifications: record("answerNotifications") as ConnectBridge["answerNotifications"],
    answerDiagnostics: record("answerDiagnostics") as ConnectBridge["answerDiagnostics"],
    updateAction: record("updateAction") as ConnectBridge["updateAction"],
    reportProblem: record("reportProblem") as ConnectBridge["reportProblem"],
    openLiveView: record("openLiveView") as ConnectBridge["openLiveView"],
    copyDiagnostics: record("copyDiagnostics") as ConnectBridge["copyDiagnostics"],
    saveDiagnostics: record("saveDiagnostics") as ConnectBridge["saveDiagnostics"],
    submitReport: record("submitReport") as ConnectBridge["submitReport"],
    openLogs: record("openLogs") as ConnectBridge["openLogs"],
    copyText: (text) => {
      calls.push(["copyText", text]);
      return answers.copy?.() ?? Promise.resolve(true);
    },
    local: {
      pickFolder: () => Promise.resolve({ status: "cancelled" }),
      listAllowances: () => Promise.resolve({ personal_enabled: false, items: [] }),
      removeAllowance: () => Promise.resolve({ personal_enabled: false, items: [] }),
      setAccess: () => Promise.resolve({ personal_enabled: false, items: [] }),
      setPersonalEnabled: (enabled) => Promise.resolve({ personal_enabled: enabled, items: [] }),
      addSite: () => Promise.resolve({ personal_enabled: false, items: [] }),
      addApp: () => Promise.resolve({ status: "cancelled" }),
      signOutSites: () => Promise.resolve(),
    },
    checkPermissions: record("checkPermissions") as ConnectBridge["checkPermissions"],
    openPermissionSettings: record(
      "openPermissionSettings",
    ) as ConnectBridge["openPermissionSettings"],
    openNotificationSettings: record(
      "openNotificationSettings",
    ) as ConnectBridge["openNotificationSettings"],
    restartApp: record("restartApp") as ConnectBridge["restartApp"],
    localPickDataFolder: record("localPickDataFolder") as ConnectBridge["localPickDataFolder"],
    localDiscover: record("localDiscover") as ConnectBridge["localDiscover"],
    localBegin: record("localBegin") as ConnectBridge["localBegin"],
    localFinish: record("localFinish") as ConnectBridge["localFinish"],
    localCancel: record("localCancel") as ConnectBridge["localCancel"],
    localOpen: record("localOpen") as ConnectBridge["localOpen"],
    localBackup: record("localBackup") as ConnectBridge["localBackup"],
    localRestore: record("localRestore") as ConnectBridge["localRestore"],
    localMove: record("localMove") as ConnectBridge["localMove"],
    localRemoveAll: record("localRemoveAll") as ConnectBridge["localRemoveAll"],
    checkInvite: (link) => {
      calls.push(["checkInvite", link]);
      return answers.invite?.() ?? Promise.resolve({ kind: "link" });
    },
    joinInvite: (link) => {
      calls.push(["joinInvite", link]);
      return answers.join?.() ?? answers.login?.() ?? Promise.resolve(compatible);
    },
    onState: (listener) => {
      push = listener;
    },
  };
  return { bridge, calls, push: (state: ConnectState) => push(state) };
}

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

describe("sign-in store over the preload bridge", () => {
  test("the first state from getState becomes the view", async () => {
    const { bridge } = stubBridge();
    const store = createSignInStore(bridge);
    expect(store.getView()).toBeNull();
    await settle();
    expect(store.getView()?.screen.kind).toBe("welcome");
  });

  test("pushed states from the main process are domain events", async () => {
    const stub = stubBridge();
    const store = createSignInStore(stub.bridge);
    await settle();
    stub.push(main({ view: "settings" }));
    expect(store.getView()?.screen.kind).toBe("settings");
  });

  test("a version check calls the bridge once and lands the answer with its id", async () => {
    const stub = stubBridge();
    const store = createSignInStore(stub.bridge, { nextId: () => 41 });
    await settle();
    store.dispatch({ type: "StartConnect" });
    const seen: string[] = [];
    store.subscribe(() => seen.push(store.getState().flow.check.phase));
    store.dispatch({ type: "CheckServer", address: "subkit.example.com" });
    expect(store.getState().flow.check).toEqual({ phase: "checking", requestId: 41 });
    await settle();
    expect(stub.calls).toEqual([["checkServer", "subkit.example.com"]]);
    expect(seen).toEqual(["checking", "done"]);
    expect(store.getView()?.screen.kind === "connect" && store.getView()?.screen).toMatchObject({
      canContinue: true,
    });
  });

  test("a check that rejects shows the broken link", async () => {
    const stub = stubBridge({ check: () => Promise.reject(new Error("down")) });
    const store = createSignInStore(stub.bridge);
    await settle();
    store.dispatch({ type: "CheckServer", address: "x" });
    await settle();
    expect(store.getState().flow.check).toEqual({ phase: "failed" });
  });

  test("a refused sign-in returns to the server step, a thrown one shows the failed notice", async () => {
    const refused: CheckResult = { ...compatible, status: "app-too-old", minAppVersion: "12.0.0" };
    const stub = stubBridge({ login: () => Promise.resolve(refused) });
    const store = createSignInStore(stub.bridge);
    await settle();
    store.dispatch({ type: "StartSignIn", origin: ORIGIN });
    await settle();
    expect(stub.calls).toEqual([["login", ORIGIN]]);
    expect(store.getState().flow.check).toEqual({ phase: "done", result: refused });

    const broken = stubBridge({ login: () => Promise.reject(new Error("ipc")) });
    const other = createSignInStore(broken.bridge);
    await settle();
    other.dispatch({ type: "StartSignIn", origin: ORIGIN });
    await settle();
    expect(broken.calls).toEqual([["login", ORIGIN]]);
    expect(other.getState().flow.failedSignIn).toBe(ORIGIN);
  });

  test("a join that cannot start shows the failed notice on the sign-in step until a retry", async () => {
    const stub = stubBridge({
      invite: () => Promise.resolve(PREVIEW),
      join: () => Promise.reject(new Error("ipc")),
    });
    const store = createSignInStore(stub.bridge);
    await settle();
    store.dispatch({ type: "ToggleInvite" });
    store.dispatch({ type: "EditInvite", link: LINK });
    store.dispatch({ type: "OpenInvite" });
    await settle();
    expect(store.getView()?.screen.kind).toBe("invite");
    store.dispatch({ type: "JoinInvite" });
    await settle();
    expect(stub.calls).toEqual([
      ["checkInvite", LINK],
      ["joinInvite", LINK],
    ]);
    const screen = store.getView()?.screen;
    if (screen?.kind !== "signin" || screen.signin.phase !== "failed")
      throw new Error("expected a failed sign-in");
    expect(screen.origin).toBe(ORIGIN);
    expect(screen.signin.strip.title).toBe("signin.failed.interrupted");
    store.dispatch({ type: "StartSignIn", origin: ORIGIN });
    const retried = store.getView()?.screen;
    expect(retried?.kind === "signin" && retried.signin.phase).toBe("ready");
  });

  test("every other effect is exactly one bridge call", async () => {
    const stub = stubBridge();
    const store = createSignInStore(stub.bridge);
    await settle();
    stub.push(main({ signedIn: { profileId: "p1", origin: ORIGIN, serverVersion: null } }));
    store.dispatch({ type: "OpenSubKit" });
    store.dispatch({ type: "CancelSignIn" });
    store.dispatch({ type: "RemoveServer", profileId: "p2" });
    store.dispatch({ type: "ToggleSettings" });
    store.dispatch({ type: "ChangeSettings", patch: { locale: "de" } });
    store.dispatch({ type: "AnswerNotifications", allow: true });
    store.dispatch({ type: "AnswerDiagnostics", share: false });
    store.dispatch({ type: "RunUpdateAction" });
    store.dispatch({ type: "ReportProblem" });
    store.dispatch({ type: "CopyDiagnostics" });
    store.dispatch({ type: "SaveDiagnostics" });
    store.dispatch({ type: "OpenLogs" });
    store.dispatch({ type: "OpenNotificationSettings" });
    store.dispatch({ type: "CheckPermissions" });
    store.dispatch({ type: "OpenPermissionSettings", key: "accessibility" });
    store.dispatch({ type: "RestartApp" });
    expect(stub.calls).toEqual([
      ["openProfile", "p1"],
      ["cancelLogin"],
      ["removeProfile", "p2"],
      ["showView", "settings"],
      ["updateSettings", { locale: "de" }],
      ["answerNotifications", true],
      ["answerDiagnostics", false],
      ["updateAction"],
      ["reportProblem"],
      ["copyDiagnostics"],
      ["saveDiagnostics"],
      ["openLogs"],
      ["openNotificationSettings"],
      ["checkPermissions"],
      ["openPermissionSettings", "accessibility"],
      ["restartApp"],
    ]);
  });

  test("copying text goes through the main process and reports whether it landed", async () => {
    const stub = stubBridge();
    const store = createSignInStore(stub.bridge);
    expect(await store.copyText("Please update the server")).toBe(true);
    expect(stub.calls).toEqual([["copyText", "Please update the server"]]);
    const refused = createSignInStore(stubBridge({ copy: () => Promise.resolve(false) }).bridge);
    expect(await refused.copyText("x")).toBe(false);
    const broken = createSignInStore(
      stubBridge({ copy: () => Promise.reject(new Error("gone")) }).bridge,
    );
    expect(await broken.copyText("x")).toBe(false);
  });

  test("unsubscribed listeners hear nothing more", async () => {
    const stub = stubBridge();
    const store = createSignInStore(stub.bridge);
    await settle();
    let heard = 0;
    const stop = store.subscribe(() => heard++);
    stub.push(main());
    stop();
    stub.push(main());
    expect(heard).toBe(1);
  });
});
