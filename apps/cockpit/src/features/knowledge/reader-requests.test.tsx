import { expect, mock, test } from "bun:test";
import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { JSDOM } from "jsdom";
import { act } from "react";

const CHILD_FLAG = "SUBKIT_SKILLS_READER_DOM_CHILD";

test("bug #1356: Skills reader navigation requests only permitted inventory data", async () => {
  if (process.env[CHILD_FLAG] !== "1") {
    const child = Bun.spawnSync([process.execPath, "test", import.meta.path], {
      env: { ...process.env, [CHILD_FLAG]: "1" },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(child.exitCode, new TextDecoder().decode(child.stderr)).toBe(0);
    return;
  }
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: "http://localhost",
  });
  for (const [name, value] of Object.entries({
    window: dom.window,
    document: dom.window.document,
    navigator: dom.window.navigator,
    HTMLElement: dom.window.HTMLElement,
    Node: dom.window.Node,
    scrollTo() {},
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  dom.window.matchMedia = (media: string) =>
    ({
      matches: false,
      media,
      onchange: null,
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
      addEventListener() {},
      removeEventListener() {},
    }) as MediaQueryList;
  notifyManager.setScheduler(queueMicrotask);
  let permissions = ["skill:read"];
  mock.module("@/app/session", () => ({
    useSessionUpdate: () => () => {},
    loginHref: () => "/login",
    useSession: () => ({ permissions }),
  }));
  const { createRoot } = await import("react-dom/client");
  const { I18nContext } = await import("@/lib/i18n-context");
  const { i18nValue } = await import("@/components/cockpit/patterns/test-utils");
  const { UiProvider } = await import("@ui/lib/ui-context");
  const { TooltipProvider } = await import("@ui/molecules/tooltip");
  const { errorCatalog } = await import("@shared/error-catalog.ts");
  const { Workflow } = await import("lucide-react");
  const { SessionContext } = await import("@/app/session-context");
  const { useMarkdownRefs } = await import("./queries");
  function References() {
    const refs = useMarkdownRefs();
    return <span>{refs.groups.flatMap((group) => group.names).join(", ")}</span>;
  }
  const { SkillsPage } = await import("./skills");
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  const requests: string[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const path = new URL(input instanceof Request ? input.url : String(input), "http://localhost")
      .pathname;
    requests.push(path);
    if (
      (path === "/v1/files" && !permissions.includes("file:read")) ||
      (path === "/v1/knowledge-sources" && !permissions.includes("knowledge:read"))
    )
      return Response.json({ code: "forbidden", message: "Forbidden" }, { status: 403 });
    if (path !== "/v1/skills") return Response.json({ items: [], total: 0 });
    return Response.json({
      items: [
        {
          id: "reader-skill",
          title: "Reader skill",
          status: "active",
          applies_to: "both",
          scope: "global",
          category: "writing",
          version: 1,
          updated_at: "2026-12-11T10:00:00Z",
          created_at: "2026-12-11T10:00:00Z",
          usage_daily: [],
        },
      ],
      total: 1,
    });
  }) as typeof fetch;
  const router = createRouter({
    routeTree: createRootRoute({ component: SkillsPage }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  const root = createRoot(dom.window.document.getElementById("root") as HTMLElement);
  try {
    await router.load();
    await act(async () => {
      root.render(
        <SessionContext.Provider value={{ permissions } as never}>
          <QueryClientProvider client={client}>
            <I18nContext.Provider value={i18nValue("en")}>
              <UiProvider lang="en" mark={Workflow} appName="SubKit" errors={errorCatalog("en")}>
                <TooltipProvider>
                  <RouterProvider router={router} />
                </TooltipProvider>
              </UiProvider>
            </I18nContext.Provider>
          </QueryClientProvider>
        </SessionContext.Provider>,
      );
    });
    expect(dom.window.document.querySelector("table")?.textContent).toContain("Reader skill");
    expect(dom.window.document.querySelector('[data-testid="kn-skills-create"]')).toBeNull();
    expect(requests).toContain("/v1/skills");
    expect(requests).not.toContain("/v1/files");
    expect(requests).not.toContain("/v1/knowledge-sources");
    // The shared hook also serves source and file editors: each grant enables only its catalog.
    for (const [grants, expected] of [
      [["file:read"], ["/v1/files"]],
      [["knowledge:read"], ["/v1/knowledge-sources"]],
      [
        ["file:read", "skill:read", "knowledge:read"],
        ["/v1/files", "/v1/skills", "/v1/knowledge-sources"],
      ],
    ] as const) {
      await act(async () => root.render(null));
      client.clear();
      requests.length = 0;
      permissions = [...grants];
      await act(async () => {
        root.render(
          <SessionContext.Provider value={{ permissions } as never}>
            <QueryClientProvider client={client}>
              <I18nContext.Provider value={i18nValue("en")}>
                <References />
              </I18nContext.Provider>
            </QueryClientProvider>
          </SessionContext.Provider>,
        );
      });
      expect([...requests].sort()).toEqual([...expected].sort());
      if (permissions.includes("skill:read"))
        expect(dom.window.document.body.textContent).toContain("Reader skill");
    }
  } finally {
    await act(async () => root.unmount());
    client.clear();
    globalThis.fetch = originalFetch;
    dom.window.close();
  }
});
