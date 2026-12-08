import { expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { act, type ReactElement } from "react";

const CHILD_FLAG = "SUBKIT_UI_DOM_CHILD";

export function isolatedDom(path: string) {
  return (name: string, body: () => Promise<void>) => {
    test(name, async () => {
      if (process.env[CHILD_FLAG] !== "1") {
        const child = Bun.spawnSync(
          [process.execPath, "test", path, "-t", name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")],
          {
            env: { ...process.env, [CHILD_FLAG]: "1" },
            stdout: "pipe",
            stderr: "pipe",
          },
        );
        expect(child.exitCode, new TextDecoder().decode(child.stderr)).toBe(0);
        return;
      }
      await body();
    });
  };
}

export interface Dom {
  window: JSDOM["window"];
  document: Document;
  render(element: ReactElement): Promise<void>;
  unmount(): Promise<void>;
  key(key: string, init?: KeyboardEventInit, target?: EventTarget): Promise<void>;
}

export async function setupDom(): Promise<Dom> {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: "http://localhost/",
    pretendToBeVisual: true,
  });
  const globals: Record<string, unknown> = {
    window: dom.window,
    document: dom.window.document,
    navigator: dom.window.navigator,
    HTMLElement: dom.window.HTMLElement,
    Node: dom.window.Node,
    KeyboardEvent: dom.window.KeyboardEvent,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals))
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  const { createRoot } = await import("react-dom/client");
  const container = dom.window.document.getElementById("root");
  if (!container) throw new Error("root missing");
  const root = createRoot(container);
  return {
    window: dom.window,
    document: dom.window.document,
    render: (element) => act(async () => root.render(element)),
    unmount: () => act(async () => root.unmount()),
    key: (key, init = {}, target = dom.window.document.body) =>
      act(async () => {
        target.dispatchEvent(
          new dom.window.KeyboardEvent("keydown", {
            key,
            bubbles: true,
            cancelable: true,
            ...init,
          }),
        );
      }),
  };
}

export async function renderHook<R>(dom: Dom, hook: () => R): Promise<{ current: () => R }> {
  const box: { value?: R } = {};
  function Probe() {
    box.value = hook();
    return null;
  }
  await dom.render(<Probe />);
  return {
    current: () => {
      if (!("value" in box)) throw new Error("hook did not render");
      return box.value as R;
    },
  };
}
