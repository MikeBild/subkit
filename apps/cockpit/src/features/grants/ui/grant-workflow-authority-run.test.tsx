import { expect, mock, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { JSDOM } from "jsdom";
import { act } from "react";
import type { Root } from "react-dom/client";
import { useOptionalSession } from "@/app/session-context";
import { I18nContext } from "@/lib/i18n-context";

const CHILD_FLAG = "SUBKIT_GRANT_RUN_DOM_CHILD";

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

interface Call {
  method: string;
  path: string;
  environment: string | null;
  headerEnvironment: string | null;
  body: Record<string, unknown> | null;
}

function preview(environment: "dev" | "prod") {
  return {
    digest: "a".repeat(64),
    eligible_for_repeated_runs: true,
    preparation_required: false,
    unavailable_steps: [],
    schedules: [],
    environments: {
      dev: { possible: true, reasons: [] },
      prod: { possible: true, reasons: [] },
    },
    recommended_environment: { environment: "dev", reason: "started_manually" },
    boundary_growth: [],
    suggested_bounds: {
      valid_from: "2026-01-01T00:00:00.000Z",
      valid_until: "2026-01-02T00:00:00.000Z",
      max_runs: 1,
    },
    execution_shape: { requests: [], iterations: [] },
    manifest: {
      workflow_id: "wf-grant",
      workflow_version_id: "version-1",
      execution_environment: environment,
      effects: [],
      issues: [],
    },
  };
}

async function grantWithRun(inputSchema: Record<string, unknown> | null) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: "http://localhost/workflows/wf-grant",
    pretendToBeVisual: true,
  });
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
  const calls: Call[] = [];
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  const globals: Record<string, unknown> = {
    window: dom.window,
    document: dom.window.document,
    navigator: dom.window.navigator,
    HTMLElement: dom.window.HTMLElement,
    HTMLInputElement: dom.window.HTMLInputElement,
    HTMLButtonElement: dom.window.HTMLButtonElement,
    HTMLFormElement: dom.window.HTMLFormElement,
    Node: dom.window.Node,
    NodeFilter: dom.window.NodeFilter,
    Element: dom.window.Element,
    EventTarget: dom.window.EventTarget,
    MutationObserver: dom.window.MutationObserver,
    CustomEvent: dom.window.CustomEvent,
    Event: dom.window.Event,
    MouseEvent: dom.window.MouseEvent,
    PointerEvent: dom.window.MouseEvent,
    KeyboardEvent: dom.window.KeyboardEvent,
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
    requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
    cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
    ResizeObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
    scrollTo: () => {},
    fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), "http://localhost");
      const method = (init?.method ?? "GET").toUpperCase();
      const headers = new Headers(init?.headers);
      calls.push({
        method,
        path: url.pathname,
        environment: url.searchParams.get("environment"),
        headerEnvironment: headers.get("x-subkit-environment"),
        body: init?.body ? JSON.parse(String(init.body)) : null,
      });
      if (url.pathname.endsWith("/authority-preview"))
        return json(preview(url.searchParams.get("environment") === "prod" ? "prod" : "dev"));
      if (url.pathname === "/v1/identity/me/setup") return json({ default_environment: "dev" });
      if (url.pathname === "/v1/workflows/wf-grant/input-schema")
        return json({ source: inputSchema ? "declared" : "none", schema: inputSchema });
      if (url.pathname === "/v1/workflows/wf-grant") return json({ name: "Daily report" });
      if (method === "POST" && url.pathname === "/v1/workflows/wf-grant/execution-authorities")
        return json(
          {
            id: "11111111-1111-4111-8111-111111111111",
            live_test: { state: "not_requested" },
          },
          201,
        );
      if (method === "POST" && url.pathname === "/v1/executions")
        return json({ execution_id: "22222222-2222-4222-8222-222222222222", status: "queued" });
      return json({ items: [], total: 0, diagnoses: [], proposals: [], unproposable: [] });
    },
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals))
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  const session = await import("@/app/session");
  mock.module("@/app/session", () => ({
    ...session,
    useSession: () =>
      useOptionalSession() ?? {
        permissions: ["workflow:read", "workflow:run", "workflow:write", "execution:read"],
      },
  }));
  const { createRoot } = await import("react-dom/client");
  const { TooltipProvider } = await import("@ui/molecules/tooltip");
  const { i18nValue } = await import("@/components/cockpit/patterns/test-utils");
  const { GrantWorkflowAuthority } = await import("./grant-workflow-authority");
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const document = dom.window.document;
  const find = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const settle = async () => {
    await act(async () => {
      for (let round = 0; round < 40; round++)
        await new Promise<void>((resolve) => setImmediate(resolve));
    });
  };
  const click = async (id: string) => {
    const element = find(id);
    if (!element) throw new Error(`${id} is missing`);
    await act(async () => {
      element.click();
    });
    await settle();
  };
  let root: Root | undefined;
  try {
    root = createRoot(document.getElementById("root") as HTMLElement);
    await act(async () => {
      root?.render(
        <QueryClientProvider client={client}>
          <I18nContext.Provider value={i18nValue()}>
            <TooltipProvider>
              <GrantWorkflowAuthority workflowId="wf-grant" versionId="version-1" />
            </TooltipProvider>
          </I18nContext.Provider>
        </QueryClientProvider>,
      );
    });
    await settle();
    await click("authority-grant-open");
    const opened = {
      startRun: find("authority-start-run") !== null,
      singleRun: find("authority-single-run") !== null,
    };
    if (opened.startRun) await click("authority-start-run");
    await click("authority-grant-confirm");
    return {
      calls,
      opened,
      runDialog: find("workflow-run-dialog") !== null || find("workflow-run-submit") !== null,
    };
  } finally {
    if (root) await act(async () => root?.unmount());
    client.clear();
  }
}

isolated(
  "the workflow page opens on production until revoked, and the run starts with the one click",
  async () => {
    const { calls, opened, runDialog } = await grantWithRun(null);
    const previews = calls.filter((call) => call.path.endsWith("/authority-preview"));
    expect(previews.at(-1)?.environment).toBe("prod");
    expect(opened).toEqual({ startRun: true, singleRun: false });
    const grants = calls.filter(
      (call) => call.method === "POST" && call.path.endsWith("/execution-authorities"),
    );
    expect(grants).toHaveLength(1);
    expect(grants[0]?.body).toMatchObject({
      execution_environment: "prod",
      valid_until: null,
      max_runs: null,
    });
    const runs = calls.filter((call) => call.method === "POST" && call.path === "/v1/executions");
    expect(runs).toHaveLength(1);
    expect(runs[0]?.headerEnvironment).toBe("prod");
    expect(runs[0]?.body).toMatchObject({ source: "saved", workflow_id: "wf-grant" });
    expect(runDialog).toBe(false);
  },
);

isolated("inputs with defaults start right away with those defaults", async () => {
  const { calls, runDialog } = await grantWithRun({
    type: "object",
    properties: { title: { type: "string", default: "Morning note" } },
    required: ["title"],
  });
  const runs = calls.filter((call) => call.method === "POST" && call.path === "/v1/executions");
  expect(runs).toHaveLength(1);
  expect(runs[0]?.body).toMatchObject({ input: { title: "Morning note" } });
  expect(runDialog).toBe(false);
});

isolated("a required input without a value offers no run with the grant", async () => {
  const { calls, opened, runDialog } = await grantWithRun({
    type: "object",
    properties: { recipient: { type: "string" } },
    required: ["recipient"],
  });
  expect(opened.startRun).toBe(false);
  expect(calls.filter((call) => call.path === "/v1/executions")).toHaveLength(0);
  expect(runDialog).toBe(false);
});
