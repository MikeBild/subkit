import { expect, mock, test } from "bun:test";
import { JSDOM } from "jsdom";
import { act } from "react";
import type { Root } from "react-dom/client";

const CHILD_FLAG = "SUBKIT_FILE_TEXT_DIALOG_DOM_CHILD";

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

async function setup(save: (text: string) => Promise<void>) {
  const queries = await import("../queries");
  mock.module("../queries", () => ({
    ...queries,
    useMarkdownRefs: () => ({ groups: [], search: "Search", hint: "Markdown" }),
  }));
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: "http://localhost",
    pretendToBeVisual: true,
  });
  dom.window.matchMedia = (media: string) =>
    ({
      matches: false,
      media,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
    }) as MediaQueryList;
  const globals: Record<string, unknown> = {
    window: dom.window,
    document: dom.window.document,
    navigator: dom.window.navigator,
    HTMLElement: dom.window.HTMLElement,
    HTMLInputElement: dom.window.HTMLInputElement,
    HTMLTextAreaElement: dom.window.HTMLTextAreaElement,
    Element: dom.window.Element,
    Node: dom.window.Node,
    NodeFilter: dom.window.NodeFilter,
    EventTarget: dom.window.EventTarget,
    MutationObserver: dom.window.MutationObserver,
    CustomEvent: dom.window.CustomEvent,
    Event: dom.window.Event,
    KeyboardEvent: dom.window.KeyboardEvent,
    MouseEvent: dom.window.MouseEvent,
    PointerEvent: dom.window.MouseEvent,
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
    requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
    cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
    IS_REACT_ACT_ENVIRONMENT: true,
    ResizeObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  };
  for (const [name, value] of Object.entries(globals))
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  const { createRoot } = await import("react-dom/client");
  const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
  const { UiProvider } = await import("@ui/lib/ui-context");
  const { errorCatalog } = await import("@shared/error-catalog.ts");
  const { Workflow } = await import("lucide-react");
  const { I18nContext } = await import("@/lib/i18n-context");
  const { i18nValue } = await import("@/components/cockpit/patterns/test-utils");
  const { FileTextDialog } = await import("./file-text-dialog");
  const saved: string[] = [];
  let closed = 0;
  const root: Root = createRoot(dom.window.document.getElementById("root") as HTMLElement);
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <I18nContext.Provider value={i18nValue("en")}>
          <UiProvider lang="en" mark={Workflow} appName="SubKit" errors={errorCatalog("en")}>
            <FileTextDialog
              open
              fileId="f1"
              name="runbook.md"
              load={async () => "# Saved"}
              save={async (text) => {
                saved.push(text);
                await save(text);
              }}
              onClose={() => {
                closed += 1;
              }}
              onSaved={() => {}}
            />
          </UiProvider>
        </I18nContext.Provider>
      </QueryClientProvider>,
    ),
  );
  const settle = () =>
    act(async () => {
      for (let round = 0; round < 8; round++)
        // allow-wall-clock: zero-delay turns let the query and dialog timers settle between steps.
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
    });
  await settle();
  const body = dom.window.document.body;
  const byTestId = (id: string) =>
    body.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  const type = async (next: string) => {
    const area = dom.window.document.getElementById("kn-files-text") as HTMLTextAreaElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, "value")?.set?.call(
        area,
        next,
      );
      area.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
    await settle();
  };
  const submit = async () => {
    await act(async () => {
      byTestId("kn-files-text-save")?.click();
    });
    await settle();
  };
  return { byTestId, type, submit, saved, closed: () => closed, settle };
}

isolated("type → preview updates in the file text editor", async () => {
  const view = await setup(async () => {});
  expect(
    view.byTestId("kn-files-text-editor-rendered")?.querySelector("h1,h2,h3,h4")?.textContent,
  ).toBe("Saved");
  await view.type("# Changed\n\nNew **line**");
  const rendered = view.byTestId("kn-files-text-editor-rendered");
  expect(rendered?.querySelector("h1,h2,h3,h4")?.textContent).toBe("Changed");
  expect(rendered?.querySelector("strong")?.textContent).toBe("line");
});

isolated("a refused save keeps the draft text in the editor", async () => {
  const view = await setup(async () => {
    throw new Error("413 file too large");
  });
  await view.type("# Draft");
  await view.submit();
  expect(view.saved).toEqual(["# Draft"]);
  expect(view.byTestId("kn-files-text-failed")?.textContent).toBe(
    "Not saved. Your text is still here.",
  );
  const area = globalThis.document.getElementById("kn-files-text") as HTMLTextAreaElement;
  expect(area.value).toBe("# Draft");
  expect(view.closed()).toBe(0);
});

isolated("text encodes to base64 as UTF-8", async () => {
  const { textBase64 } = await import("./file-text-dialog");
  expect(textBase64("naïve café")).toBe(Buffer.from("naïve café", "utf8").toString("base64"));
});
