export type StoryRequest = { method: string; path: string; body: unknown };
export type StoryRoute = (request: StoryRequest) => unknown;

export function storyEngine(routes: Record<string, StoryRoute>) {
  const sent: StoryRequest[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input), location.href);
    const method = (init?.method ?? "GET").toUpperCase();
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    const path = url.pathname.replace(/^.*?(\/v1\/)/, "/v1/");
    const request = { method, path, body };
    sent.push(request);
    const route = routes[`${method} ${path}`];
    if (!route) return new Response(JSON.stringify({ code: "not_found" }), { status: 404 });
    return new Response(JSON.stringify(route(request)), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  return {
    sent,
    restore: () => {
      globalThis.fetch = original;
    },
  };
}
