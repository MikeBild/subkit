import { chmodSync, existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { TakeoverFrame } from "@shared/device/takeover.ts";
import { app, dialog, powerMonitor, powerSaveBlocker } from "electron";
import { type Locale, t } from "../shared/i18n.ts";
import { helperBinaryPath } from "../shared/local/agent-desktop-bundle.ts";
import { browserCliPath, shouldInstallBrowser } from "../shared/local/browser-runtime.ts";
import type { ComputerSnapshot } from "../shared/local/computer-allowances.ts";
import { wireAllowances } from "../shared/local/files-allowances.ts";
import {
  askedEvent,
  confirmationsPath,
  pendingAsks,
  requestedDevice,
} from "../shared/local/live-confirmations.ts";
import { endsSession } from "../shared/local/live-progress.ts";
import { browserSessionConfig } from "../shared/local/memory-profile.ts";
import { permissionGranted } from "../shared/local/permission-model.ts";
import { MacPermissions } from "../shared/local/permission-port.ts";
import type { RunnerBrowserConfig, RunnerState } from "../shared/local/runner-port.ts";
import { appLog } from "./app-log.ts";
import { createBrowserHost } from "./browser-host.ts";
import { KeepAwake } from "./keep-awake.ts";
import { type LivePort, LiveUi } from "./live-ui.ts";
import { appForBundleId } from "./local-allowances.ts";
import { LocalWiring } from "./local-wiring.ts";
import { deviceMemorySource } from "./memory-profile.ts";
import { electronPermissionSystem } from "./permissions-mac.ts";
import { RunnerWiring } from "./runner-wiring.ts";
import type { SecretVault } from "./vault.ts";
import { PATHS } from "./windows.ts";
import type { WorkspaceApi } from "./workspace-api.ts";

const HELPERS = {
  packaged: app.isPackaged,
  platform: process.platform,
  arch: process.arch,
  resourcesPath: process.resourcesPath,
  appRoot: app.getAppPath(),
};

export interface DeviceTarget {
  api: WorkspaceApi;
  origin: string;
  profileId: string;
  installationId: string | null;
  localWorkspaceOrigin: string | null;
}

export interface DeviceGlueOptions {
  vault: SecretVault;
  locale: () => Locale;
  target: () => DeviceTarget | null;
  render: () => void;
  liveChanged: () => void;
  takeoverFrame: (origin: string, session: string, frame: TakeoverFrame) => void;
  showPermissions: () => void;
  onError: (scope: string, error: unknown) => void;
}

const RUNNER_ENDED: ReadonlySet<RunnerState | "crashed" | "given_up"> = new Set([
  "crashed",
  "given_up",
  "stopped",
  "revoked",
]);

export class DeviceGlue {
  readonly permissions = new MacPermissions(electronPermissionSystem(() => this.computerHelper()));
  private readonly userData = app.getPath("userData");
  private readonly browserHost = createBrowserHost({
    dataDir: join(this.userData, "browser"),
    tmpDir: app.getPath("temp"),
    cliPath: browserCliPath(HELPERS) ?? "",
    platform: process.platform,
    arch: process.arch,
    fetch,
  });
  readonly local: LocalWiring;
  readonly runner: RunnerWiring;
  readonly live: LiveUi;
  private readonly asks = new Set<string>();
  private readonly awake = new KeepAwake(powerSaveBlocker);
  private liveActive = false;
  runnerState: string | null = null;
  private personalWas = false;
  private browserInstalling = false;
  private readonly appAsks = new Map<string, Promise<boolean>>();

  constructor(private readonly options: DeviceGlueOptions) {
    const onError = options.onError;
    this.local = new LocalWiring({
      userData: this.userData,
      home: homedir(),
      target: options.target,
      onChange: () => this.changed(),
      onError,
    });
    const port: LivePort = {
      stop: () => this.runner.stop(),
      handBack: (commandId) => this.runner.handBack(commandId),
      takeoverInput: (commandId, input) => this.runner.takeoverInput(commandId, input),
    };
    this.live = new LiveUi({
      locale: options.locale,
      port: () => port,
      now: () => Date.now(),
      origin: () => options.target()?.origin ?? null,
      onChange: options.liveChanged,
      onTakeoverFrame: options.takeoverFrame,
      onActive: (active) => {
        if (active === this.liveActive) return;
        this.liveActive = active;
        options.render();
      },
      onError,
    });
    this.runner = new RunnerWiring({
      script: PATHS.runner,
      userData: this.userData,
      version: app.getVersion(),
      locale: options.locale,
      vault: options.vault,
      allowances: this.local.allowances,
      computer: () => this.local.allowances.computer(this.computerHelper()),
      browser: (runnerId) => this.browserConfig(runnerId),
      browserHost: this.browserHost,
      permissions: () => this.permissions.check().permissions,
      onLive: (event, screenshot) => {
        if (event.type === "started")
          this.awake.apply({ type: "task_started", session_id: event.session_id });
        this.live.push(event, screenshot);
      },
      onTakeoverFrame: (commandId, frame) => this.live.takeoverFrame(commandId, frame),
      onAskApp: (app) => this.askOnce(app),
      onBusy: (commandId, busy) =>
        this.awake.apply({ type: busy ? "step_started" : "step_ended", command_id: commandId }),
      onExit: (code) => {
        appLog.info("runner.exit", { exit_code: code });
        this.awake.apply({ type: "runner_ended" });
      },
      idleSeconds: () => powerMonitor.getSystemIdleTime(),
      target: options.target,
      onEnrolled: () => this.local.sync(),
      onState: (state) => {
        this.runnerState = state;
        appLog[state === "crashed" || state === "given_up" ? "warn" : "info"]("runner.state", {
          runner_state: state,
        });
        if (RUNNER_ENDED.has(state)) this.awake.apply({ type: "runner_ended" });
      },
      onError,
    });
  }

  load(): void {
    this.local.load();
    this.personalWas = this.local.allowances.personalEnabled();
    this.installBrowserWhenNeeded();
    this.browserHost
      .removeUnused(Date.now())
      .catch((error) => this.options.onError("browser.profiles", error));
  }

  signOutSites(): Promise<void> {
    return this.browserHost.signOutEverywhere();
  }

  liveShown(): boolean {
    return this.liveActive;
  }

  refresh(): void {
    this.runner.refresh();
    this.local.sync();
  }

  async permissionsChecked(): Promise<void> {
    await this.permissions.refresh();
    this.runner.computerChanged();
  }

  onStreamEvent(name: string, data: string): void {
    if (endsSession(name, data, this.live.session())) {
      this.awake.apply({ type: "task_ended" });
      this.live.push({ type: "finished" });
    }
    const device = requestedDevice(name, data);
    if (device !== null) void this.loadAsks(device);
  }

  stop(): void {
    this.awake.apply({ type: "runner_ended" });
    this.live.closeAll();
    this.local.stop();
    void this.runner.shutdown();
  }

  private computerHelper(): ComputerSnapshot["helper"] {
    const path = helperBinaryPath(HELPERS);
    if (path === null || !existsSync(path)) return null;
    const state_root = join(this.userData, "computer");
    try {
      mkdirSync(state_root, { recursive: true, mode: 0o700 });
      chmodSync(state_root, 0o700);
    } catch (error) {
      this.options.onError("computer.state", error);
      return null;
    }
    return { path, state_root };
  }

  private browserConfig(runnerId: string): RunnerBrowserConfig | null {
    const runtime = this.browserHost.runtime();
    if (runtime === null) return null;
    const sites = wireAllowances(runnerId, {
      folders: [],
      keep_out: [],
      sites: [...this.local.allowances.sites()],
    });
    return {
      cli_path: runtime.cli_path,
      version: runtime.version,
      data_dir: join(this.userData, "browser"),
      sites: sites.flatMap((site) => (site.kind === "site" ? [site] : [])),
      ...browserSessionConfig(deviceMemorySource.current().profile),
    };
  }

  private changed(): void {
    const personal = this.local.allowances.personalEnabled();
    if (personal && !this.personalWas) this.personalTurnedOn();
    this.personalWas = personal;
    this.runner.allowancesChanged();
    this.runner.computerChanged();
    this.installBrowserWhenNeeded();
    this.runner.refresh();
  }

  private installBrowserWhenNeeded(): void {
    const needed = shouldInstallBrowser({
      personal_enabled: this.local.allowances.personalEnabled(),
      sites: this.local.allowances.sites().length,
      state: this.browserHost.state(),
    });
    if (!needed || this.browserInstalling) return;
    this.browserInstalling = true;
    void this.browserHost
      .installChrome(AbortSignal.timeout(30 * 60_000))
      .then(() => this.runner.refresh())
      .catch((error) => this.options.onError("browser.install", error))
      .finally(() => {
        this.browserInstalling = false;
      });
  }

  private askOnce(asked: { bundle_id: string; name: string | null }): Promise<boolean> {
    const open = this.appAsks.get(asked.bundle_id);
    if (open) return open;
    const answer = this.askToAllowApp(asked).finally(() => this.appAsks.delete(asked.bundle_id));
    this.appAsks.set(asked.bundle_id, answer);
    return answer;
  }

  private async askToAllowApp(asked: { bundle_id: string; name: string | null }): Promise<boolean> {
    try {
      const app = await appForBundleId(asked.bundle_id);
      if (app === null) return false;
      const locale = this.options.locale();
      const name = app.display;
      const answer = await dialog.showMessageBox({
        type: "question",
        message: t(locale, "askApp.title", { app: name }),
        detail: t(locale, "askApp.detail", { app: name }),
        buttons: [t(locale, "askApp.allow"), t(locale, "askApp.deny")],
        defaultId: 1,
        cancelId: 1,
      });
      if (answer.response !== 0) return false;
      this.local.allowances.allowApp(app);
      return true;
    } catch (error) {
      this.options.onError("computer.ask_app", error);
      return false;
    }
  }

  private personalTurnedOn(): void {
    const permissions = this.permissions.check().permissions;
    const ready =
      permissionGranted(permissions, "accessibility") && permissionGranted(permissions, "screen");
    if (ready || this.computerHelper() === null) return;
    this.options.showPermissions();
    void this.permissions
      .requestMissingOnce()
      .catch((error) => this.options.onError("permissions.request", error));
  }

  private async loadAsks(deviceId: string): Promise<void> {
    const target = this.options.target();
    if (!target || this.local.allowances.runnerIdFor(target.origin) !== deviceId) return;
    try {
      const response = await target.api.send("GET", confirmationsPath(deviceId));
      for (const ask of pendingAsks(response.json)) {
        if (this.asks.has(ask.confirmation_id)) continue;
        this.asks.add(ask.confirmation_id);
        this.live.push(askedEvent(ask, Date.now()));
      }
    } catch (error) {
      this.options.onError("live.asks", error);
    }
  }
}
