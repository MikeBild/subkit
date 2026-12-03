import { expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { act } from "react";
import type { Root } from "react-dom/client";
import { I18nContext } from "@/lib/i18n-context";
import { ChatCardBoundary } from "./card-boundary";

const CHILD_FLAG = "SUBKIT_CHAT_CARD_BOUNDARY_DOM_CHILD";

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

function Broken(): never {
  throw new Error("card exploded");
}

isolated("a crashing card shows its fallback while the other cards keep rendering", async () => {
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
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals))
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  const quiet = console.error;
  console.error = () => {};
  const { createRoot } = await import("react-dom/client");
  const { i18nValue } = await import("@/components/cockpit/patterns/test-utils");
  const element = (id: string) =>
    dom.window.document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const list = (brokenKey: string, broken: boolean) => (
    <I18nContext.Provider value={i18nValue("en")}>
      <ChatCardBoundary
        kind="result"
        resetKey={brokenKey}
        testId="card-0"
        render={() => (broken ? <Broken /> : <p data-testid="card-0-body">fixed</p>)}
      />
      <ChatCardBoundary
        kind="question"
        resetKey="stable"
        testId="card-1"
        render={() => <p data-testid="card-1-body">still here</p>}
      />
      <ChatCardBoundary
        kind="activity"
        resetKey="mapping"
        testId="card-2"
        render={() => {
          throw new Error("mapping failed");
        }}
      />
    </I18nContext.Provider>
  );
  let root: Root | undefined;
  try {
    root = createRoot(dom.window.document.getElementById("root") as HTMLElement);
    await act(async () => root?.render(list("call-1:input-available", true)));
    expect(element("card-0-failed")?.dataset.cardKind).toBe("result");
    expect(element("card-0-body")).toBeNull();
    expect(element("card-1-body")?.textContent).toBe("still here");
    expect(element("card-1-failed")).toBeNull();
    expect(element("card-2-failed")?.dataset.cardKind).toBe("activity");

    await act(async () => root?.render(list("call-1:output-available", false)));
    expect(element("card-0-failed")).toBeNull();
    expect(element("card-0-body")?.textContent).toBe("fixed");
  } finally {
    if (root) await act(async () => root?.unmount());
    console.error = quiet;
  }
});
