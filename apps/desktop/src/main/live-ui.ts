import {
  type TakeoverFrame,
  type TakeoverInput,
  TakeoverInputSchema,
} from "@shared/device/takeover.ts";
import { globalShortcut, type IpcMainInvokeEvent, ipcMain, nativeTheme, session } from "electron";
import {
  type CockpitImage,
  type CockpitLive,
  cockpitLive,
  liveChatHref,
} from "../shared/cockpit-live.ts";
import { dictionary, type Locale } from "../shared/i18n.ts";
import {
  isLiveUrl,
  LIVE_CHANNELS,
  type LiveWindowState,
  STOP_ACCELERATOR,
} from "../shared/live-ipc.ts";
import {
  decideLive,
  INITIAL_LIVE,
  type LiveCommand,
  type LiveEffect,
  type LiveEvent,
  type LiveState,
  liveSnapshot,
  overlayVisible,
  reduceLive,
  resumesLive,
  stopAvailable,
} from "../shared/local/live-view-model.ts";
import { serveAppFiles } from "./app-protocol.ts";
import { confineToAppScheme, hardenSession } from "./hardening.ts";
import { OverlayPill } from "./overlay.ts";
import { PATHS } from "./windows.ts";

export const LIVE_PARTITION = "live";

export interface LivePort {
  stop(): void;
  handBack(commandId: string): void;
  takeoverInput(commandId: string, input: TakeoverInput): void;
}

export interface LiveUiHooks {
  locale(): Locale;
  port(): LivePort | null;
  now(): number;
  origin(): string | null;
  onActive(active: boolean): void;
  onChange(): void;
  onTakeoverFrame(origin: string, session: string, frame: TakeoverFrame): void;
  onError(scope: string, error: unknown): void;
}

export class LiveUi {
  private state: LiveState = INITIAL_LIVE;
  private screenshot: Uint8Array | null = null;
  private screenshotAt: number | null = null;
  private takeover: { command_id: string; frame: TakeoverFrame } | null = null;
  private origin: string | null = null;
  private shortcut = false;
  private shortcutFailed = false;
  private readonly overlay: OverlayPill;

  constructor(private readonly hooks: LiveUiHooks) {
    this.overlay = new OverlayPill({
      preload: PATHS.livePreload,
      partition: LIVE_PARTITION,
      onError: hooks.onError,
    });
  }

  serve(): void {
    const live = session.fromPartition(LIVE_PARTITION);
    hardenSession(live, null);
    confineToAppScheme(live);
    serveAppFiles(live, PATHS.liveRoot);
  }

  push(event: LiveEvent, screenshot?: Uint8Array): void {
    if (event.type === "started" || resumesLive(this.state, event)) {
      this.screenshot = null;
      this.screenshotAt = null;
      this.origin = this.hooks.origin();
    }
    if (event.type === "screenshot" && screenshot) {
      this.screenshot = screenshot;
      this.screenshotAt = this.hooks.now();
    }
    this.state = reduceLive(this.state, event);
    this.sync();
  }

  chatHref(): string | undefined {
    return liveChatHref(this.state);
  }

  stop(): void {
    this.command({ type: "stop" });
  }

  cockpit(origin: string): CockpitLive | null {
    return this.origin === origin ? cockpitLive(this.state, this.screenshotAt) : null;
  }

  cockpitImage(origin: string): CockpitImage | null {
    return this.origin === origin && this.screenshot !== null
      ? { version: this.state.screenshot, png: this.screenshot }
      : null;
  }

  cockpitStop(origin: string, session: string): void {
    if (this.owns(origin, session)) this.stop();
  }

  cockpitHandBack(origin: string, session: string): void {
    if (this.owns(origin, session)) this.command({ type: "hand_back" });
  }

  takeoverFrame(commandId: string, frame: TakeoverFrame): void {
    if (this.controlled() !== commandId) return;
    this.takeover = { command_id: commandId, frame };
    this.showTakeover();
  }

  cockpitFrame(origin: string): void {
    if (this.origin === origin) this.showTakeover();
  }

  private showTakeover(): void {
    const { session_id } = this.state;
    if (this.takeover !== null && this.origin !== null && session_id !== null)
      this.hooks.onTakeoverFrame(this.origin, session_id, this.takeover.frame);
  }

  cockpitInput(origin: string, session: string, raw: unknown): void {
    const commandId = this.controlled();
    const input = TakeoverInputSchema.safeParse(raw);
    if (commandId !== null && input.success && this.owns(origin, session))
      this.hooks.port()?.takeoverInput(commandId, input.data);
  }

  private controlled(): string | null {
    if (this.state.status !== "handover" || this.state.capability !== "browser") return null;
    return this.state.steps.find((step) => step.status === "waiting")?.command_id ?? null;
  }

  private owns(origin: string, session: string): boolean {
    return this.origin === origin && this.state.session_id === session;
  }

  session(): string | null {
    return this.state.session_id;
  }

  active(): boolean {
    return stopAvailable(this.state);
  }

  closeAll(): void {
    this.unregisterShortcut();
    this.overlay.hide();
  }

  registerIpc(): void {
    const handle = (channel: string, action: () => unknown) => {
      ipcMain.handle(channel, (event) => {
        if (!this.fromOverlay(event)) throw new Error("Unexpected sender");
        return action();
      });
    };
    handle(LIVE_CHANNELS.getState, () => this.windowState());
    handle(LIVE_CHANNELS.stop, () => this.stop());
  }

  refresh(): void {
    this.sync();
  }

  private command(command: LiveCommand): void {
    const decision = decideLive(this.state, command);
    this.state = decision.state;
    for (const effect of decision.effects) this.run(effect);
    this.sync();
  }

  private run(effect: LiveEffect): void {
    const port = this.hooks.port();
    if (!port) return;
    try {
      if (effect.kind === "stop") port.stop();
      else port.handBack(effect.command_id);
    } catch (error) {
      this.hooks.onError(`live.${effect.kind}`, error);
    }
  }

  private fromOverlay(event: IpcMainInvokeEvent): boolean {
    const frame = event.senderFrame;
    return (
      frame !== null &&
      frame === event.sender.mainFrame &&
      isLiveUrl(frame.url) &&
      event.sender === this.overlay.contents
    );
  }

  private windowState(): LiveWindowState {
    const locale = this.hooks.locale();
    return {
      locale,
      dark: nativeTheme.shouldUseDarkColors,
      messages: dictionary(locale),
      live: liveSnapshot(this.state),
    };
  }

  private sync(): void {
    if (this.takeover?.command_id !== this.controlled()) this.takeover = null;
    this.hooks.onActive(stopAvailable(this.state));
    if (overlayVisible(this.state)) this.overlay.show();
    else this.overlay.hide();
    if (stopAvailable(this.state)) this.registerShortcut();
    else this.unregisterShortcut();
    this.overlay.contents?.send(LIVE_CHANNELS.state, this.windowState());
    this.hooks.onChange();
  }

  private registerShortcut(): void {
    if (this.shortcut || this.shortcutFailed) return;
    try {
      this.shortcut = globalShortcut.register(STOP_ACCELERATOR, () => this.stop());
      if (!this.shortcut)
        this.hooks.onError("live.shortcut", new Error(`${STOP_ACCELERATOR} is taken`));
    } catch (error) {
      this.hooks.onError("live.shortcut", error);
    }
    this.shortcutFailed = !this.shortcut;
  }

  private unregisterShortcut(): void {
    this.shortcutFailed = false;
    if (!this.shortcut) return;
    globalShortcut.unregister(STOP_ACCELERATOR);
    this.shortcut = false;
  }
}
