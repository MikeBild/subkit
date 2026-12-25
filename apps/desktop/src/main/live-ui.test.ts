import { expect, mock, test } from "bun:test";
import type { TakeoverFrame } from "@shared/device/takeover.ts";

mock.module("electron", () => ({
  globalShortcut: { register: () => true, unregister: () => {} },
  ipcMain: {},
  nativeTheme: { shouldUseDarkColors: false },
  session: {},
}));
mock.module("./app-protocol.ts", () => ({ serveAppFiles: () => {} }));
mock.module("./hardening.ts", () => ({ confineToAppScheme: () => {}, hardenSession: () => {} }));
mock.module("./windows.ts", () => ({ PATHS: { livePreload: "", liveRoot: "" } }));
mock.module("./overlay.ts", () => ({
  OverlayPill: class {
    contents = null;
    show() {}
    hide() {}
  },
}));
const { LiveUi } = await import("./live-ui.ts");

const ORIGIN = "https://subkit.example";
const frame = { seq: 1, width: 10, height: 10, url: null, jpeg: new Uint8Array([1]) };

test("a chat that opens late still gets the only image of a page that stands still", () => {
  const sent: TakeoverFrame[] = [];
  const live = new LiveUi({
    locale: () => "en",
    port: () => null,
    now: () => 0,
    origin: () => ORIGIN,
    onActive: () => {},
    onChange: () => {},
    onTakeoverFrame: (_origin, _session, next) => void sent.push(next),
    onError: () => {},
  });
  live.push({
    type: "started",
    session_id: "conv-1",
    source: "chat",
    capability: "browser",
    target: "",
  });
  live.push({ type: "running", command_id: "c1", kind: "browser.handover", target: "Sign in" });
  live.push({ type: "handover", command_id: "c1" });
  live.takeoverFrame("c1", frame);
  expect(sent).toHaveLength(1);
  live.cockpitFrame("https://other.example");
  expect(sent).toHaveLength(1);
  live.cockpitFrame(ORIGIN);
  expect(sent).toHaveLength(2);
  live.push({ type: "result", command_id: "c1", result: { status: "stopped" } });
  live.cockpitFrame(ORIGIN);
  expect(sent).toHaveLength(2);
});
