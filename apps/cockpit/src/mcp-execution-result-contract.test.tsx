import { expect, mock, test } from "bun:test";
import { JSDOM } from "jsdom";
import { act } from "react";

const CHILD_FLAG = "SUBKIT_COCKPIT_MCP_RESULT_CHILD";

type ToolResult = {
  structuredContent?: unknown;
  content?: { type: string; text?: string }[];
};

interface HostApp {
  onhostcontextchanged?: (context: { locale?: string; theme?: string }) => void;
  ontoolresult?: (message: ToolResult) => void;
}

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

async function mountEntry(hostContext: { locale?: string; theme?: string }) {
  const dom = new JSDOM('<!doctype html><html><body><div id="result"></div></body></html>', {
    url: "http://localhost/mcp/execution-result",
    pretendToBeVisual: true,
  });
  dom.window.matchMedia = (query: string): MediaQueryList => ({
    matches: false,
    media: query,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => false,
  });
  const globals: Record<string, unknown> = {
    window: dom.window,
    document: dom.window.document,
    navigator: dom.window.navigator,
    HTMLElement: dom.window.HTMLElement,
    Node: dom.window.Node,
    MutationObserver: dom.window.MutationObserver,
    matchMedia: dom.window.matchMedia,
    localStorage: dom.window.localStorage,
    Event: dom.window.Event,
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
    requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
    cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals))
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  const hosts: HostApp[] = [];
  mock.module("@modelcontextprotocol/ext-apps", () => ({
    App: class implements HostApp {
      onhostcontextchanged?: HostApp["onhostcontextchanged"];
      ontoolresult?: HostApp["ontoolresult"];
      constructor() {
        hosts.push(this);
      }
      connect() {
        return Promise.resolve();
      }
      getHostContext() {
        return hostContext;
      }
    },
  }));
  await act(async () => {
    await import("./mcp-execution-result");
    await new Promise<void>((resolve) => setImmediate(resolve));
  });
  expect(hosts).toHaveLength(1);
  const host = hosts[0]!;
  const deliver = async (message: ToolResult) => {
    await act(async () => {
      host.ontoolresult?.(message);
    });
  };
  const byTestId = (id: string) => dom.window.document.querySelector(`[data-testid="${id}"]`);
  return { dom, deliver, byTestId };
}

isolated(
  "renders the run result card from structured tool content in the host locale",
  async () => {
    const { dom, deliver, byTestId } = await mountEntry({ locale: "de-DE", theme: "dark" });
    try {
      expect(byTestId("run-result-card")).toBeNull();
      await deliver({
        structuredContent: {
          data: {
            execution: {
              status: "succeeded",
              finished_at: "2026-12-05T09:30:00.000Z",
              record_links: [
                {
                  url: "https://app.hubspot.com/contacts/1/record/0-1/42",
                  label: "Ada Lovelace",
                  connector: "hubspot",
                  connector_name: "HubSpot",
                  step_key: "create_contact",
                },
              ],
            },
            outcome: { steps: { succeeded: 2, total: 3 } },
          },
        },
      });
      expect(dom.window.document.documentElement.lang).toBe("de");
      expect(dom.window.document.documentElement.classList.contains("dark")).toBe(true);
      expect(byTestId("run-result-card-title")?.textContent).toBe("Fertig");
      expect(byTestId("run-result-card-facts")?.textContent).toContain("2 von 3 erledigt");
      const open = byTestId("run-result-card-open-0");
      expect(open?.getAttribute("href")).toBe("https://app.hubspot.com/contacts/1/record/0-1/42");
      expect(open?.textContent).toContain("In HubSpot ansehen");
    } finally {
      dom.window.close();
    }
  },
);

isolated("falls back to the JSON text part and ignores results it cannot read", async () => {
  const { dom, deliver, byTestId } = await mountEntry({ locale: "en-US" });
  try {
    await deliver({ content: [{ type: "text", text: "not json" }] });
    await deliver({ content: [{ type: "text", text: JSON.stringify({ execution: "missing" }) }] });
    expect(byTestId("run-result-card")).toBeNull();
    await deliver({
      content: [{ type: "text", text: JSON.stringify({ execution: { status: "failed" } }) }],
    });
    expect(dom.window.document.documentElement.lang).toBe("en");
    expect(byTestId("run-result-card-title")?.textContent).toBe("Failed");
    expect(byTestId("run-result-card-facts")).toBeNull();
    expect(byTestId("run-result-card-open-0")).toBeNull();
  } finally {
    dom.window.close();
  }
});
