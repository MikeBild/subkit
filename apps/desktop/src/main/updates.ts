import { homedir, tmpdir } from "node:os";
import { app } from "electron";
import {
  classifyUpdateError,
  initialUpdateState,
  reduceUpdate,
  restartRequest,
  type UpdateEvent,
  type UpdateState,
  updateBusy,
  updateErrorEvent,
} from "../shared/updates.ts";
import { appLog } from "./app-log.ts";
import { CHANNEL } from "./channel.ts";
import {
  type DiagnosticsEnv,
  type DiagnosticsIo,
  type DiagnosticsLog,
  logVolumes,
  nodeDiagnosticsIo,
  recordInstallAttempt,
  reportPreviousUpdate,
} from "./update-diagnostics.ts";
import { verifyDownloadedUpdate } from "./update-verify.ts";

declare const SUBKIT_DESKTOP_UPDATES: boolean;

const CHECK_INTERVAL_MS = 6 * 60 * 60_000;
export const INSTALL_WATCHDOG_MS = 3 * 60_000;

export type InstallWatchdog = (fire: () => void) => () => void;

export const installWatchdog: InstallWatchdog = (fire) => {
  const timer = setTimeout(fire, INSTALL_WATCHDOG_MS);
  return () => clearTimeout(timer);
};

export interface UpdateHooks {
  onState(state: UpdateState): void;
  onError(scope: string, error: unknown): void;
}

export interface UpdateDiagnostics {
  previousAttempt(): void;
  downloaded(version: string): void;
  beforeInstall(version: string): void;
}

function diagnosticsEnv(): DiagnosticsEnv {
  return {
    execPath: process.execPath,
    tmpDir: tmpdir(),
    homeDir: homedir(),
    userDataDir: app.getPath("userData"),
    bundleId: CHANNEL.appId,
    platform: process.platform,
    version: app.getVersion(),
  };
}

export function updateDiagnostics(
  env: () => DiagnosticsEnv = diagnosticsEnv,
  io: DiagnosticsIo = nodeDiagnosticsIo,
  log: DiagnosticsLog = appLog,
): UpdateDiagnostics {
  const guarded = (stage: string, run: (current: DiagnosticsEnv) => void) => {
    try {
      run(env());
    } catch (error) {
      log.warn("update.diagnostics_failed", { stage, error: messageOf(error) });
    }
  };
  return {
    previousAttempt: () => guarded("launch", (current) => reportPreviousUpdate(current, io, log)),
    downloaded: (version) =>
      guarded("downloaded", (current) => logVolumes("downloaded", version, current, io, log)),
    beforeInstall: (version) =>
      guarded("before_install", (current) => recordInstallAttempt(version, current, io, log)),
  };
}

export function updatesEnabled(): boolean {
  return SUBKIT_DESKTOP_UPDATES && app.isPackaged && CHANNEL.channel === "production";
}

async function updater() {
  const { autoUpdater } = await import("electron-updater");
  return autoUpdater;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class UpdateController {
  private state: UpdateState = initialUpdateState(updatesEnabled());
  private install: (() => void) | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastError: unknown = null;
  private reported = false;
  private cancelWatchdog: (() => void) | null = null;

  constructor(
    private readonly hooks: UpdateHooks,
    private readonly diagnostics: UpdateDiagnostics = updateDiagnostics(),
    private readonly armWatchdog: InstallWatchdog = installWatchdog,
  ) {}

  get current(): UpdateState {
    return this.state;
  }

  async start(): Promise<void> {
    if (this.timer) return;
    if (!this.reported) {
      this.reported = true;
      this.diagnostics.previousAttempt();
    }
    if (this.state.phase === "disabled") return;
    const autoUpdater = await updater();
    autoUpdater.autoDownload = true;
    const verifyChecksums = process.platform === "win32";
    autoUpdater.autoInstallOnAppQuit = !verifyChecksums;
    autoUpdater.allowDowngrade = false;
    autoUpdater.allowPrerelease = false;
    autoUpdater.disableWebInstaller = true;
    autoUpdater.forceDevUpdateConfig = false;
    autoUpdater.logger = null;
    let pendingVersion: string | null = null;
    const beforeInstall = () => {
      if (pendingVersion === null) return;
      this.diagnostics.beforeInstall(pendingVersion);
      pendingVersion = null;
    };
    app.once("quit", (_event, exitCode) => {
      if (exitCode === 0 && autoUpdater.autoInstallOnAppQuit) beforeInstall();
    });
    autoUpdater.on("checking-for-update", () => this.dispatch({ type: "checking" }));
    autoUpdater.on("update-not-available", (info) => {
      appLog.info("update.not_available", { latest: info.version });
      this.dispatch({ type: "not-available" });
    });
    autoUpdater.on("update-available", (info) => {
      appLog.info("update.available", { latest: info.version });
      this.dispatch({ type: "available", version: info.version });
    });
    autoUpdater.on("download-progress", (progress) =>
      this.dispatch({ type: "progress", percent: progress.percent }),
    );
    const accept = (version: string) => {
      pendingVersion = version;
      autoUpdater.autoInstallOnAppQuit = true;
      this.install = () => {
        beforeInstall();
        this.watchInstall();
        try {
          autoUpdater.quitAndInstall();
        } catch (error) {
          this.installFailed(error);
        }
      };
      this.dispatch({ type: "downloaded", version });
    };
    autoUpdater.on("update-downloaded", (info) => {
      this.diagnostics.downloaded(info.version);
      if (!verifyChecksums) {
        accept(info.version);
        return;
      }
      void (async () => {
        try {
          const verdict = await verifyDownloadedUpdate(info.version, info.downloadedFile);
          if (verdict.ok) {
            appLog.info("update.verified", { version: info.version });
            accept(info.version);
            return;
          }
          appLog.warn("update.rejected", { version: info.version, reason: verdict.reason });
          this.fail(
            new Error(`update ${info.version} failed its checksum check: ${verdict.reason}`),
          );
        } catch (error) {
          appLog.warn("update.verify_failed", { version: info.version, error: messageOf(error) });
          this.fail(error);
        }
      })();
    });
    autoUpdater.on("error", (error) =>
      this.state.phase === "installing" ? this.installFailed(error) : this.fail(error),
    );
    this.timer = setInterval(() => void this.check(), CHECK_INTERVAL_MS);
    this.timer.unref();
    await this.check();
  }

  async check(): Promise<void> {
    if (this.state.phase === "disabled" || this.state.phase === "ready") return;
    if (updateBusy(this.state)) return;
    appLog.info("update.check", { channel: CHANNEL.channel, current: app.getVersion() });
    this.lastError = null;
    this.dispatch({ type: "checking" });
    try {
      await (await updater()).checkForUpdates();
    } catch (error) {
      this.fail(error);
    }
  }

  restart(): boolean {
    const request = restartRequest(this.state, this.install !== null);
    if (request !== "install") return request === "pending";
    const install = this.install;
    this.dispatch({ type: "install" });
    install?.();
    return true;
  }

  private watchInstall(): void {
    this.cancelWatchdog?.();
    this.cancelWatchdog = this.armWatchdog(() => {
      this.cancelWatchdog = null;
      this.installFailed(new Error("the app did not quit to install the update"));
    });
  }

  private installFailed(error: unknown): void {
    this.cancelWatchdog?.();
    this.cancelWatchdog = null;
    if (this.state.phase !== "installing") return;
    this.lastError = error;
    appLog.warn("update.install_failed", { version: this.state.version, error: messageOf(error) });
    this.hooks.onError("updates", error);
    this.dispatch({ type: "install-failed" });
  }

  private fail(error: unknown): void {
    if (error === this.lastError) return;
    this.lastError = error;
    const info = classifyUpdateError(error);
    const fields = { kind: info.kind, url: info.url, status: info.status, code: info.code };
    const event = updateErrorEvent(this.state, info, messageOf(error));
    if (event.type === "not-available") {
      appLog.warn("update.feed_missing", fields);
      this.dispatch(event);
      return;
    }
    appLog.warn("update.failed", { ...fields, phase: this.state.phase });
    this.hooks.onError("updates", error);
    this.dispatch(event);
  }

  private dispatch(event: UpdateEvent): void {
    const next = reduceUpdate(this.state, event);
    if (JSON.stringify(next) === JSON.stringify(this.state)) return;
    if (next.phase !== this.state.phase) appLog.info("update.state", { phase: next.phase });
    this.state = next;
    this.hooks.onState(next);
  }
}
