import type { TakeoverFrame } from "@shared/device/takeover.ts";
import { contextBridge, ipcRenderer } from "electron";
import type { CockpitLive } from "../shared/cockpit-live.ts";
import {
  BRIDGE_CAPABILITIES,
  BRIDGE_PROTOCOL_VERSION,
  COCKPIT_CHANNELS,
  type CockpitBridge,
  type DesktopSettingsView,
  desktopSettingsPatch,
} from "../shared/ipc.ts";
import type { ShellStatus } from "../shared/status-model.ts";

const bridge: CockpitBridge = {
  protocolVersion: BRIDGE_PROTOCOL_VERSION,
  platform: process.platform,
  capabilities: BRIDGE_CAPABILITIES,
  sessionEnded: () => ipcRenderer.send(COCKPIT_CHANNELS.sessionEnded),
  setLocale: (locale) => {
    if (locale === "de" || locale === "en") ipcRenderer.send(COCKPIT_CHANNELS.setLocale, locale);
  },
  diagnostics: () => ipcRenderer.invoke(COCKPIT_CHANNELS.diagnostics),
  captureWindow: () => ipcRenderer.invoke(COCKPIT_CHANNELS.captureWindow),
  status: () => ipcRenderer.invoke(COCKPIT_CHANNELS.status),
  onStatus: (listener) => {
    if (typeof listener !== "function") return () => {};
    const handler = (_event: unknown, status: ShellStatus) => listener(status);
    ipcRenderer.on(COCKPIT_CHANNELS.statusChanged, handler);
    return () => ipcRenderer.removeListener(COCKPIT_CHANNELS.statusChanged, handler);
  },
  desktopSettings: () => ipcRenderer.invoke(COCKPIT_CHANNELS.desktopSettings),
  updateDesktopSettings: (patch) =>
    ipcRenderer.invoke(COCKPIT_CHANNELS.updateDesktopSettings, desktopSettingsPatch(patch)),
  runUpdateAction: () => ipcRenderer.invoke(COCKPIT_CHANNELS.runUpdateAction),
  recheckServer: () => ipcRenderer.invoke(COCKPIT_CHANNELS.recheckServer),
  openLocalCapabilities: () => ipcRenderer.invoke(COCKPIT_CHANNELS.openLocalCapabilities),
  live: {
    state: () => ipcRenderer.invoke(COCKPIT_CHANNELS.live),
    onState: (listener) => {
      if (typeof listener !== "function") return () => {};
      const handler = (_event: unknown, live: CockpitLive | null) => listener(live);
      ipcRenderer.on(COCKPIT_CHANNELS.liveChanged, handler);
      return () => ipcRenderer.removeListener(COCKPIT_CHANNELS.liveChanged, handler);
    },
    image: () => ipcRenderer.invoke(COCKPIT_CHANNELS.liveImage),
    stop: (sessionId) => ipcRenderer.invoke(COCKPIT_CHANNELS.liveStop, String(sessionId)),
    onFrame: (listener) => {
      if (typeof listener !== "function") return () => {};
      const handler = (_event: unknown, sessionId: string, frame: TakeoverFrame) =>
        listener(sessionId, frame);
      ipcRenderer.on(COCKPIT_CHANNELS.liveFrame, handler);
      ipcRenderer.send(COCKPIT_CHANNELS.liveFrameWanted);
      return () => ipcRenderer.removeListener(COCKPIT_CHANNELS.liveFrame, handler);
    },
    input: (sessionId, input) =>
      ipcRenderer.invoke(COCKPIT_CHANNELS.liveInput, String(sessionId), input),
    handBack: (sessionId) => ipcRenderer.invoke(COCKPIT_CHANNELS.liveHandBack, String(sessionId)),
  },
  onDesktopSettings: (listener) => {
    if (typeof listener !== "function") return () => {};
    const handler = (_event: unknown, settings: DesktopSettingsView) => listener(settings);
    ipcRenderer.on(COCKPIT_CHANNELS.desktopSettingsChanged, handler);
    return () => ipcRenderer.removeListener(COCKPIT_CHANNELS.desktopSettingsChanged, handler);
  },
  onFeedbackRequested: (listener) => {
    if (typeof listener !== "function") return () => {};
    const handler = () => listener();
    ipcRenderer.on(COCKPIT_CHANNELS.feedbackRequested, handler);
    ipcRenderer.send(COCKPIT_CHANNELS.feedbackListening, true);
    return () => {
      ipcRenderer.removeListener(COCKPIT_CHANNELS.feedbackRequested, handler);
      ipcRenderer.send(COCKPIT_CHANNELS.feedbackListening, false);
    };
  },
};

if (process.isMainFrame) contextBridge.exposeInMainWorld("subkitDesktop", bridge);
