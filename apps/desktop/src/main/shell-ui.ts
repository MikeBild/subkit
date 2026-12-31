import { randomUUID } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { type DropChoice, placedHref } from "@shared/drop-choice.ts";
import { BrowserWindow, type IpcMainInvokeEvent, ipcMain, nativeTheme, screen } from "electron";
import type { NativeNotification } from "../shared/attention.ts";
import {
  type BrowserSheet,
  connectorPath,
  namedSheet,
  openSheet,
  reduceSheet,
  SHEET_CLOSE_MS,
  type SignInFinished,
} from "../shared/browser-sheet-model.ts";
import {
  baseName,
  choiceBlocker,
  type DroppedFile,
  type DropSheet,
  type DropVia,
  inboxFileNote,
  inboxRoute,
  MAX_DROP_FILES,
  openDrop,
  reduceDrop,
  sourceName,
} from "../shared/drop-model.ts";
import { dictionary, type Locale, t } from "../shared/i18n.ts";
import { dropOwners, enqueueNote, waitingFor } from "../shared/note-outbox.ts";
import {
  type CaptureState,
  canSend,
  type Draft,
  draftNote,
  INITIAL_CAPTURE,
  type IntakeNote,
  intakeHref,
  intakeNote,
  newCapture,
  reduceCapture,
} from "../shared/quick-capture-model.ts";
import {
  isDropChoice,
  isShellUrl,
  SHELL_CHANNELS,
  type ShellState,
  type ShellView,
  shellUrl,
} from "../shared/shell-ipc.ts";
import { captureBounds, overlayBounds } from "../shared/window-frame.ts";
import { contentTypeOf } from "../shared/workspace-requests.ts";
import { guardWebContents, securePreferences } from "./hardening.ts";
import { type NoteOutbox, outboxSender } from "./note-outbox.ts";
import { PATHS } from "./windows.ts";
import type { WorkspaceApi } from "./workspace-api.ts";

export const SHELL_PARTITION = "shell";

const SENT_CLOSE_MS = 900;

export interface ShellUiHooks {
  locale(): Locale;
  online(): boolean;
  workspace(): WorkspaceApi | null;
  owner(): string | null;
  outbox: NoteOutbox;
  render(): void;
  cockpitWindow(): BrowserWindow | null;
  openCockpit(href: string): void;
  reloadCockpit(): void;
  notify(content: NativeNotification, onClick: () => void): void;
  openExternal(url: string): void;
  onError(scope: string, error: unknown): void;
}

interface Pending {
  path: string;
  file: DroppedFile;
}

export class ShellUi {
  private readonly windows = new Map<ShellView, BrowserWindow>();
  private capture: CaptureState = INITIAL_CAPTURE;
  private draft: Draft | null = null;
  private drop: DropSheet | null = null;
  private dropPaths: Pending[] = [];
  private sheet: BrowserSheet | null = null;
  private readonly sendWaiting: () => Promise<void>;

  constructor(private readonly hooks: ShellUiHooks) {
    this.sendWaiting = outboxSender({
      outbox: this.hooks.outbox,
      target: () => {
        const api = this.hooks.workspace();
        const owner = this.hooks.owner();
        return api && owner && this.hooks.online()
          ? { owner, createNote: (note) => api.createNote(note) }
          : null;
      },
      delivered: (itemId, note, owner) => {
        this.announceSent(itemId, note, owner);
        this.hooks.render();
      },
      onError: (error) => this.hooks.onError("capture.flush", error),
    });
  }

  private create(view: ShellView): BrowserWindow {
    const existing = this.windows.get(view);
    if (existing && !existing.isDestroyed()) return existing;
    const parent = view === "capture" ? null : this.visibleCockpit();
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    const bounds =
      view === "capture"
        ? captureBounds(area)
        : overlayBounds(parent ? parent.getContentBounds() : null, area);
    const window = new BrowserWindow({
      ...bounds,
      show: false,
      frame: false,
      transparent: true,
      hasShadow: false,
      backgroundColor: "#00000000",
      resizable: false,
      movable: view === "capture",
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: view === "capture",
      ...(parent ? { parent } : {}),
      webPreferences: securePreferences(PATHS.shellPreload, SHELL_PARTITION),
    });
    if (parent) {
      const follow = () => {
        if (!window.isDestroyed() && !parent.isDestroyed())
          window.setBounds(parent.getContentBounds());
      };
      parent.on("resize", follow);
      parent.on("move", follow);
      window.once("closed", () => {
        if (parent.isDestroyed()) return;
        parent.removeListener("resize", follow);
        parent.removeListener("move", follow);
      });
    }
    guardWebContents(window.webContents, (url) => (isShellUrl(url) ? "allow" : "deny"));
    window.on("closed", () => {
      if (this.windows.get(view) === window) this.windows.delete(view);
      this.onClosed(view);
    });
    if (view === "capture") {
      window.on("blur", () => {
        if (this.capture.phase !== "sending" && !window.isDestroyed()) window.close();
      });
    }
    this.windows.set(view, window);
    window.once("ready-to-show", () => {
      window.show();
      window.focus();
    });
    void window.loadURL(shellUrl(view)).catch((error) => this.hooks.onError("shell.load", error));
    return window;
  }

  private visibleCockpit(): BrowserWindow | null {
    const cockpit = this.hooks.cockpitWindow();
    return cockpit && !cockpit.isDestroyed() && cockpit.isVisible() ? cockpit : null;
  }

  private closeView(view: ShellView): void {
    const window = this.windows.get(view);
    if (window && !window.isDestroyed()) window.close();
  }

  private onClosed(view: ShellView): void {
    if (view === "capture" && this.capture.phase !== "sending")
      this.capture = newCapture(this.capture);
    if (view === "drop" && this.drop?.phase !== "placing") {
      this.drop = null;
      this.dropPaths = [];
    }
    if (view === "sheet") this.sheet = null;
  }

  private state(view: ShellView): ShellState {
    const locale = this.hooks.locale();
    return {
      view,
      locale,
      platform: process.platform,
      dark: nativeTheme.shouldUseDarkColors,
      messages: dictionary(locale),
      online: this.hooks.online(),
      signedIn: this.hooks.workspace() !== null && this.hooks.owner() !== null,
      capture: this.capture,
      drop: this.drop,
      sheet: this.sheet,
    };
  }

  refresh(): void {
    for (const [view, window] of this.windows) {
      if (!window.isDestroyed()) window.webContents.send(SHELL_CHANNELS.state, this.state(view));
    }
  }

  private viewOf(event: IpcMainInvokeEvent): ShellView | null {
    const frame = event.senderFrame;
    if (!frame || frame !== event.sender.mainFrame || !isShellUrl(frame.url)) return null;
    for (const [view, window] of this.windows) {
      if (!window.isDestroyed() && window.webContents === event.sender) return view;
    }
    return null;
  }

  registerIpc(): void {
    const handle = (
      channel: string,
      action: (view: ShellView, ...args: unknown[]) => unknown | Promise<unknown>,
    ) => {
      ipcMain.handle(channel, (event, ...args: unknown[]) => {
        const view = this.viewOf(event);
        if (!view) throw new Error("Unexpected sender");
        return action(view, ...args);
      });
    };
    handle(SHELL_CHANNELS.getState, (view) => this.state(view));
    handle(SHELL_CHANNELS.close, (view) => this.closeView(view));
    handle(SHELL_CHANNELS.sendNote, (view, text, captureId) => {
      if (view === "capture" && typeof text === "string") return this.sendNote(text, captureId);
      return undefined;
    });
    handle(SHELL_CHANNELS.place, (view, choice) => {
      if (view === "drop" && isDropChoice(choice)) return this.place(choice);
      return undefined;
    });
    handle(SHELL_CHANNELS.reopenBrowser, (view) => {
      if (view === "sheet" && this.sheet) this.hooks.openExternal(this.sheet.url);
    });
  }

  openCapture(): void {
    if (!this.hooks.workspace()) return;
    const phase = this.capture.phase;
    if (phase === "sent" || phase === "queued") this.capture = newCapture(this.capture);
    else if (phase !== "editing" && phase !== "sending")
      this.capture = { ...this.capture, phase: "editing" };
    const window = this.create("capture");
    if (window.isVisible()) window.focus();
    this.refresh();
  }

  private async sendNote(text: string, captureId: unknown): Promise<void> {
    const api = this.hooks.workspace();
    const owner = this.hooks.owner();
    if (captureId !== this.capture.id) return;
    if (!api || !owner) {
      this.refresh();
      return;
    }
    if (!canSend(text, this.capture.phase)) return;
    const note = draftNote(this.draft, this.capture.id, owner, text, () =>
      intakeNote(text, new Date(), randomUUID()),
    );
    if (!note) return;
    this.draft = { captureId: this.capture.id, owner, note };
    this.capture = reduceCapture(this.capture, { type: "send" });
    this.refresh();
    if (!this.hooks.online()) {
      this.queue(owner, note);
      return;
    }
    try {
      const itemId = await api.createNote(note);
      this.capture = reduceCapture(this.capture, { type: "sent", itemId });
      this.announceSent(itemId, note, owner);
      this.refresh();
      this.closeLater();
    } catch (error) {
      this.hooks.onError("capture.send", error);
      if (this.hooks.owner() !== owner) {
        this.capture = reduceCapture(this.capture, { type: "signedOut" });
        this.refresh();
        return;
      }
      if (!this.hooks.online()) {
        this.queue(owner, note);
        return;
      }
      this.capture = reduceCapture(this.capture, { type: "failed" });
      this.refresh();
    }
  }

  private queue(owner: string, note: IntakeNote): void {
    const saved = this.hooks.outbox.save((outbox) => enqueueNote(outbox, owner, note));
    if (!saved.ok) {
      this.hooks.onError("capture.queue", saved.error);
      this.capture = reduceCapture(this.capture, { type: "unsaved" });
      this.refresh();
      return;
    }
    this.capture = reduceCapture(this.capture, { type: "queued" });
    this.hooks.render();
    this.closeLater();
  }

  private closeLater(): void {
    const { id } = this.capture;
    const window = this.windows.get("capture");
    setTimeout(() => {
      if (this.capture.id === id && this.windows.get("capture") === window)
        this.closeView("capture");
    }, SENT_CLOSE_MS);
  }

  private announceSent(itemId: string, note: IntakeNote, owner: string): void {
    if (this.hooks.owner() !== owner) return;
    const locale = this.hooks.locale();
    this.hooks.notify(
      {
        id: `capture:${itemId}`,
        title: t(locale, "quick.sent"),
        body: note.title,
        href: intakeHref(itemId),
        urgency: "low",
        silent: true,
      },
      () => {
        if (this.hooks.owner() === owner) this.hooks.openCockpit(intakeHref(itemId));
      },
    );
  }

  waiting(): number {
    return waitingFor(this.hooks.outbox.entries, this.hooks.owner()).length;
  }

  discardNotesOf(owners: readonly string[]): void {
    if (owners.length === 0) return;
    const saved = this.hooks.outbox.save((outbox) => dropOwners(outbox, owners));
    if (!saved.ok) this.hooks.onError("capture.discard", saved.error);
  }

  flushQueued(): Promise<void> {
    return this.sendWaiting();
  }

  async openDrop(paths: readonly string[], via: DropVia): Promise<void> {
    if (!this.hooks.workspace()) return;
    const found: Pending[] = [];
    for (const path of paths.slice(0, MAX_DROP_FILES)) {
      try {
        const info = await lstat(path);
        if (!info.isFile()) continue;
        const name = baseName(path);
        found.push({ path, file: { name, size: info.size } });
      } catch (error) {
        this.hooks.onError("drop.stat", error);
      }
    }
    if (!found.length) return;
    if (this.drop) {
      this.drop = reduceDrop(this.drop, { type: "add", files: found.map((f) => f.file), via });
      const known = new Set(this.dropPaths.map((pending) => pending.file.name));
      this.dropPaths = [...this.dropPaths, ...found.filter((f) => !known.has(f.file.name))];
    } else {
      this.drop = openDrop(
        found.map((f) => f.file),
        via,
      );
      this.dropPaths = found;
    }
    this.hooks.openCockpit("");
    this.create("drop");
    this.refresh();
  }

  private async place(choice: DropChoice): Promise<void> {
    const api = this.hooks.workspace();
    const sheet = this.drop;
    if (!api || !sheet || sheet.phase === "placing") return;
    if (choiceBlocker(choice, sheet.files, this.hooks.online())) return;
    this.drop = reduceDrop(sheet, { type: "place", choice });
    this.refresh();
    try {
      const ids: string[] = [];
      for (const { path, file } of this.dropPaths) {
        const bytes = new Uint8Array(await readFile(path));
        if (bytes.byteLength !== file.size) throw new Error("file changed while placing");
        const contentType = contentTypeOf(file.name);
        if (choice === "file") ids.push(await api.uploadFile(file.name, contentType, bytes));
        if (choice === "source")
          ids.push(
            await api.createSource({ name: file.name, contentType, bytes }, sourceName(file.name)),
          );
        if (choice === "chat") ids.push(await api.stageForChat(file.name, contentType, bytes));
        if (choice === "inbox") {
          const route = inboxRoute(file);
          if (route === "file") ids.push(await api.createInboxFile(file.name, contentType, bytes));
          if (route === "text") {
            const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
            const note = inboxFileNote(file.name, text, new Date(), randomUUID());
            if (note) ids.push(await api.createNote(note));
          }
        }
      }
      const href = placedHref(choice, ids);
      this.drop = null;
      this.dropPaths = [];
      this.closeView("drop");
      this.hooks.openCockpit(href);
    } catch (error) {
      this.hooks.onError("drop.place", error);
      if (this.drop) this.drop = reduceDrop(this.drop, { type: "failed" });
      this.refresh();
    }
  }

  openSheet(url: string, connectorId: string | null): void {
    const sheet = openSheet(url, connectorId);
    if (!sheet) return;
    this.sheet = sheet;
    this.hooks.openExternal(url);
    this.create("sheet");
    this.refresh();
    if (connectorId) void this.nameSheet(connectorId);
  }

  private async nameSheet(connectorId: string): Promise<void> {
    const api = this.hooks.workspace();
    if (!api) return;
    try {
      const { status, json } = await api.send("GET", connectorPath(connectorId));
      if (status < 200 || status >= 300) return;
      const named = namedSheet(this.sheet, connectorId, json);
      if (named === this.sheet) return;
      this.sheet = named;
      this.refresh();
    } catch (error) {
      this.hooks.onError("sheet.connector", error);
    }
  }

  signInFinished(event: SignInFinished): void {
    const before = this.sheet;
    this.sheet = reduceSheet(before, { type: "finished", event });
    const phase = this.sheet?.phase;
    if (!this.sheet || this.sheet === before || phase === undefined || phase === "open") return;
    this.refresh();
    this.hooks.reloadCockpit();
    const ended = this.sheet;
    setTimeout(() => {
      if (this.sheet !== ended) return;
      this.sheet = null;
      this.closeView("sheet");
    }, SHEET_CLOSE_MS[phase]);
  }

  closeAll(): void {
    for (const view of [...this.windows.keys()]) this.closeView(view);
  }
}
