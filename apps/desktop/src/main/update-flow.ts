import { type BrowserWindow, dialog } from "electron";
import { type Locale, t } from "../shared/i18n.ts";
import {
  type StatusNotification,
  updateNotice,
  updateNotification,
} from "../shared/status-model.ts";
import type { MenuUpdateItem } from "../shared/tray-model.ts";
import { type UpdateState, updateAction, updateMenuLabel } from "../shared/updates.ts";
import { appLog } from "./app-log.ts";
import { UpdateController } from "./updates.ts";

export interface UpdateHost {
  locale(): Locale;
  announce(notification: StatusNotification): void;
  render(): void;
  showSettings(): void;
  confirmRestart(): Promise<boolean>;
  beforeQuit(): void;
  cancelQuit(): void;
  onError(scope: string, error: unknown): void;
  dialogParent?(): BrowserWindow | null;
}

export class UpdateFlow {
  private readonly controller: UpdateController;
  private offered: string | null = null;
  private restarting = false;
  private last: UpdateState = { phase: "idle" };

  constructor(private readonly host: UpdateHost) {
    this.controller = new UpdateController({
      onState: (state) => this.onState(state),
      onError: (scope, error) => host.onError(scope, error),
    });
  }

  get current(): UpdateState {
    return this.controller.current;
  }

  start(): Promise<void> {
    return this.controller.start();
  }

  menuItem(locale: Locale): MenuUpdateItem | null {
    const state = this.controller.current;
    if (state.phase === "disabled") return null;
    const { key, vars } = updateMenuLabel(state);
    return { label: t(locale, key, vars), enabled: updateAction(state) !== null };
  }

  async check(): Promise<void> {
    const action = updateAction(this.controller.current);
    if (action === "restart") {
      this.restart();
      return;
    }
    this.host.showSettings();
    if (action === "check") await this.controller.check();
  }

  async runAction(): Promise<void> {
    const action = updateAction(this.controller.current);
    if (action === "restart") this.restart();
    else if (action === "check") await this.controller.check();
  }

  private onState(state: UpdateState): void {
    const version = updateNotice(this.last, state);
    const installAborted = this.last.phase === "installing" && state.phase !== "installing";
    this.last = state;
    if (installAborted) this.host.cancelQuit();
    if (version) this.host.announce(updateNotification(version, this.host.locale()));
    this.host.render();
    if (state.phase !== "ready" || this.offered === state.version) return;
    this.offered = state.version;
    const readyVersion = state.version;
    setImmediate(() => void this.offerRestart(readyVersion));
  }

  private restart(): void {
    if (this.restarting || this.controller.current.phase === "installing") return;
    this.restarting = true;
    void this.host
      .confirmRestart()
      .then((go) => {
        if (!go) return;
        this.host.beforeQuit();
        if (!this.controller.restart()) this.host.cancelQuit();
      })
      .finally(() => {
        this.restarting = false;
      });
  }

  private async offerRestart(version: string): Promise<void> {
    const locale = this.host.locale();
    const options = {
      type: "info" as const,
      message: t(locale, "updates.ready.title"),
      detail: t(locale, "updates.ready.body", { version }),
      buttons: [t(locale, "updates.restart"), t(locale, "updates.later")],
      defaultId: 0,
      cancelId: 1,
    };
    const parent = this.host.dialogParent?.() ?? null;
    appLog.info("update.prompt", { version, attached: parent !== null });
    const choice = parent
      ? await dialog.showMessageBox(parent, options)
      : await dialog.showMessageBox(options);
    if (choice.response === 0) this.restart();
  }
}
