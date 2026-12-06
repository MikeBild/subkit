import { expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { act } from "react";

const CHILD_FLAG = "SUBKIT_FEEDBACK_REQUESTS_DOM_CHILD";

function isolated(name: string, body: () => Promise<void>) {
  test(name, async () => {
    if (process.env[CHILD_FLAG] !== "1") {
      const child = Bun.spawnSync([process.execPath, "test", import.meta.path, "-t", name], {
        env: { ...process.env, [CHILD_FLAG]: "1" },
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(child.exitCode, new TextDecoder().decode(child.stderr)).toBe(0);
      return;
    }
    await body();
  });
}

async function mount(url: string) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url,
    pretendToBeVisual: true,
  });
  let desktopRequest: (() => void) | null = null;
  const desktop = {
    protocolVersion: 2,
    diagnostics: async () => ({}),
    captureWindow: async () => null,
    onFeedbackRequested: (listener: () => void) => {
      desktopRequest = listener;
      return () => {
        desktopRequest = null;
      };
    },
  };
  Object.defineProperty(dom.window, "subkitDesktop", { configurable: true, value: desktop });
  Object.defineProperty(dom.window, "matchMedia", {
    configurable: true,
    value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  });
  const globals: Record<string, unknown> = {
    window: dom.window,
    document: dom.window.document,
    navigator: dom.window.navigator,
    HTMLElement: dom.window.HTMLElement,
    Node: dom.window.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals))
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  const { createRoot } = await import("react-dom/client");
  const { useFeedbackRequests } = await import("./feedback-dialog");
  const requests: string[] = [];
  const onRequested = () => requests.push("support");
  function Probe({ search }: { search: string }) {
    useFeedbackRequests(search, onRequested);
    return null;
  }
  const container = dom.window.document.getElementById("root");
  if (!container) throw new Error("missing root");
  const root = createRoot(container);
  await act(async () => root.render(<Probe search={dom.window.location.search} />));
  return { dom, root, requests, desktopRequest: () => desktopRequest };
}

isolated("the feedback parameter asks for the support entry once and clears itself", async () => {
  const { dom, root, requests } = await mount("http://localhost/cockpit/chat?feedback=1");
  expect(requests).toEqual(["support"]);
  expect(dom.window.location.search).toBe("");
  await act(async () => root.unmount());
});

isolated("a desktop tray request asks for the support entry, not the old dialog", async () => {
  const { root, requests, desktopRequest } = await mount("http://localhost/cockpit/chat");
  expect(requests).toEqual([]);
  const request = desktopRequest();
  expect(request).not.toBeNull();
  await act(async () => request?.());
  expect(requests).toEqual(["support"]);
  await act(async () => root.unmount());
  expect(desktopRequest()).toBeNull();
});
