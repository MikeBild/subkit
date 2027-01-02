import { expect, mock, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { JSDOM } from "jsdom";
import { act } from "react";
import type { Root } from "react-dom/client";

const CHILD_FLAG = "SUBKIT_CONNECTOR_CREDENTIALS_DOM_CHILD";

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
  }, 30_000);
}

type Connection = { id: string; name: string; service_name: string | null };

function install(dom: JSDOM) {
  dom.window.scrollTo = () => {};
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
    Node: dom.window.Node,
    NodeFilter: dom.window.NodeFilter,
    Element: dom.window.Element,
    EventTarget: dom.window.EventTarget,
    MutationObserver: dom.window.MutationObserver,
    ResizeObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
    CustomEvent: dom.window.CustomEvent,
    Event: dom.window.Event,
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
    requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
    cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
    scrollTo: () => {},
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals))
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}

async function openSheet(
  connections: Connection[],
  signIn: { onSignIn: () => void; serviceName: string | null } | null,
  inspect: (document: Document, window: JSDOM["window"]) => Promise<void>,
) {
  const actual = await import("@/api/call");
  mock.module("@/api/call", () => ({
    ...actual,
    apiCall: async (method: string, path: string) => {
      if (method === "get" && path === "/v1/connections") return { items: connections };
      if (method === "get" && path === "/v1/connectors/{id}/credential") return null;
      return {};
    },
  }));
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: "http://localhost/cockpit/connectors/connector-1",
    pretendToBeVisual: true,
  });
  install(dom);
  const { createRoot } = await import("react-dom/client");
  const { TooltipProvider } = await import("@ui/molecules/tooltip");
  const { I18nContext } = await import("@/lib/i18n-context");
  const { i18nValue } = await import("@/components/cockpit/patterns/test-utils");
  const { ConnectorCredentials } = await import("./connector-credentials");
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const settle = async () => {
    for (let round = 0; round < 50; round++) {
      await act(async () => {
        await new Promise<void>((resolve) => dom.window.requestAnimationFrame(() => resolve()));
      });
      if (client.isFetching() === 0 && round >= 4) return;
    }
  };
  let root: Root | undefined;
  try {
    root = createRoot(dom.window.document.getElementById("root") as HTMLElement);
    await act(async () => {
      root?.render(
        <QueryClientProvider client={client}>
          <I18nContext.Provider value={i18nValue("en")}>
            <TooltipProvider>
              <ConnectorCredentials
                connectorId="connector-1"
                connectorName="Gmail"
                authType="oauth2"
                headerNames={[]}
                signsInAtProvider={signIn !== null}
                signIn={
                  signIn
                    ? { start: signIn.onSignIn, pending: false, serviceName: signIn.serviceName }
                    : null
                }
                state="credentials_missing"
                canWrite
                replacing
                onReplacing={() => {}}
              />
            </TooltipProvider>
          </I18nContext.Provider>
        </QueryClientProvider>,
      );
    });
    await settle();
    await inspect(dom.window.document, dom.window);
  } finally {
    if (root) await act(async () => root?.unmount());
    client.clear();
    dom.window.close();
  }
}

const sheetOf = (document: Document) => {
  const sheet = document.querySelector('[data-testid="connector-credential-sheet"]');
  if (!sheet) throw new Error("credential sheet is not open");
  return sheet;
};

isolated(
  "bug #1669: without an account connection the sheet offers the provider sign-in, not an empty picker",
  async () => {
    let started = 0;
    await openSheet([], { onSignIn: () => started++, serviceName: "Gmail" }, async (document) => {
      const sheet = sheetOf(document);
      expect(sheet.querySelector('[data-testid="connector-connection"]')).toBeNull();
      expect(sheet.querySelector('[data-testid="connector-connection-apply"]')).toBeNull();
      expect(sheet.textContent).toContain("No account connected yet.");
      const signIn = sheet.querySelector<HTMLButtonElement>(
        '[data-testid="connector-credential-sign-in"]',
      );
      if (!signIn) throw new Error("no sign-in action in the sheet");
      expect(signIn.textContent).toContain("Sign in with Gmail");
      await act(async () => signIn.click());
      expect(started).toBe(1);
    });
  },
);

isolated(
  "bug #1669: without an account connection and without a browser sign-in the sheet names the next step",
  async () => {
    await openSheet([], null, async (document) => {
      const sheet = sheetOf(document);
      expect(sheet.querySelector('[data-testid="connector-connection"]')).toBeNull();
      expect(sheet.querySelector('[data-testid="connector-connection-apply"]')).toBeNull();
      expect(sheet.querySelector('[data-testid="connector-credential-sign-in"]')).toBeNull();
      const next = sheet.querySelector('[data-testid="connector-credential-no-connection"]');
      expect(next?.textContent).toContain("No account connected yet.");
      expect(next?.textContent).toContain("Account connections");
    });
  },
);

isolated("with account connections the sheet lists them to choose from", async () => {
  await openSheet(
    [
      { id: "conn-1", name: "work@example.test", service_name: "Google" },
      { id: "conn-2", name: "Shared inbox", service_name: null },
    ],
    { onSignIn: () => {}, serviceName: "Gmail" },
    async (document) => {
      const sheet = sheetOf(document);
      const select = sheet.querySelector<HTMLSelectElement>('[data-testid="connector-connection"]');
      if (!select) throw new Error("no connection picker");
      expect([...select.options].map((option) => option.textContent)).toEqual([
        "Choose…",
        "Google · work@example.test",
        "Shared inbox",
      ]);
      expect(sheet.querySelector('[data-testid="connector-connection-apply"]')).not.toBeNull();
    },
  );
});
