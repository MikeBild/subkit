import { expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { act } from "react";

const CHILD_FLAG = "SUBKIT_PAGE_TABS_DOM_CHILD";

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

isolated("switching tabs back and forth always shows the tab the address names", async () => {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: "http://localhost/cockpit/connectors/c1",
    pretendToBeVisual: true,
  });
  const globals: Record<string, unknown> = {
    window: dom.window,
    document: dom.window.document,
    navigator: dom.window.navigator,
    HTMLElement: dom.window.HTMLElement,
    Node: dom.window.Node,
    MouseEvent: dom.window.MouseEvent,
    KeyboardEvent: dom.window.KeyboardEvent,
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
    scrollTo: () => {},
    requestAnimationFrame: (callback: FrameRequestCallback) => {
      queueMicrotask(() => callback(0));
      return 0;
    },
    cancelAnimationFrame: () => {},
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals))
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  const { createRoot } = await import("react-dom/client");
  const { createBrowserHistory, createRootRoute, createRouter, RouterProvider } = await import(
    "@tanstack/react-router"
  );
  const { PageTabs } = await import("./page-tabs");

  const tabs = [
    { value: "overview", label: "Overview", testId: "tab-overview", content: <p>overview body</p> },
    { value: "usage", label: "Usage", testId: "tab-usage", content: <p>usage body</p> },
  ];
  const history = createBrowserHistory({ window: dom.window as unknown as Window });
  const router = createRouter({
    history,
    routeTree: createRootRoute({
      component: () => <PageTabs tabs={tabs} param="tab" testId="page" defaultValue="overview" />,
    }),
  });
  await router.load();
  const root = createRoot(dom.window.document.getElementById("root") as HTMLElement);
  await act(async () => root.render(<RouterProvider router={router} />));

  const trigger = (id: string) =>
    dom.window.document.querySelector<HTMLElement>(`[data-testid="${id}"]`) as HTMLElement;
  const press = async (id: string) => {
    await act(async () => {
      trigger(id).dispatchEvent(
        new dom.window.MouseEvent("mousedown", { bubbles: true, button: 0 }),
      );
    });
  };
  const selected = () =>
    ["overview", "usage"].filter(
      (value) => trigger(`tab-${value}`).getAttribute("aria-selected") === "true",
    );

  for (let round = 0; round < 5; round += 1) {
    await press("tab-usage");
    expect(history.location.search).toBe("?tab=usage");
    expect(selected()).toEqual(["usage"]);
    await press("tab-overview");
    expect(history.location.search).toBe("");
    expect(selected()).toEqual(["overview"]);
  }

  await act(async () => history.push("/cockpit/connectors/c1?tab=usage"));
  expect(selected()).toEqual(["usage"]);
  await act(async () => history.replace("/cockpit/connectors/c1"));
  expect(selected()).toEqual(["overview"]);
  await act(async () => root.unmount());
});
