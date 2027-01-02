import { expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { act } from "react";

const CHILD_FLAG = "SUBKIT_CHAT_PANELS_DOM_CHILD";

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

async function revealAt(width: number, list: "open" | "closed") {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: "http://localhost/cockpit/chat",
    pretendToBeVisual: true,
  });
  dom.window.localStorage.setItem("sk-chat-list", list);
  Object.defineProperty(dom.window, "innerWidth", { configurable: true, value: width });
  Object.defineProperty(dom.window, "matchMedia", {
    configurable: true,
    value: (query: string) => ({ matches: width >= Number(/\d+/.exec(query)?.[0]) }),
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
  const { useChatPanels } = await import("./panels");
  let panels: ReturnType<typeof useChatPanels> | null = null;
  function Probe() {
    panels = useChatPanels();
    return null;
  }
  const container = dom.window.document.getElementById("root");
  if (!container) throw new Error("missing root");
  const root = createRoot(container);
  const current = () => {
    if (!panels) throw new Error("the panels were not rendered");
    return panels;
  };
  await act(async () => root.render(<Probe />));
  await act(async () => current().revealDetails());
  const revealed = { docked: current().detailsDocked(), open: current().detailsOpen };
  await act(async () => current().setDetailsOpen(true));
  const chosen = current().detailsOpen;
  await act(async () => root.unmount());
  return { ...revealed, chosen };
}

isolated("details never cover the chat by themselves while the list is open", async () => {
  expect(await revealAt(1024, "open")).toEqual({ docked: false, open: false, chosen: true });
  expect(await revealAt(1279, "open")).toEqual({ docked: false, open: false, chosen: true });
});

isolated("details open by themselves where they fit beside the chat", async () => {
  expect(await revealAt(1280, "open")).toEqual({ docked: true, open: true, chosen: true });
  expect(await revealAt(1024, "closed")).toEqual({ docked: true, open: true, chosen: true });
});
