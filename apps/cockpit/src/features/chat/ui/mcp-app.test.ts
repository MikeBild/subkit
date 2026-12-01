import { afterEach, expect, test } from "bun:test";
import { loadMcpApp, sandboxDocument } from "./mcp-app";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((next) => {
    resolve = next;
  });
  return { promise, resolve };
}

function response(callId: string) {
  return new Response(
    JSON.stringify({
      connector_id: `connector-${callId}`,
      tool: "search",
      resource: { uri: `ui://example/${callId}`, mime_type: "text/html", html: `<p>${callId}</p>` },
      result: { content: [{ type: "text", text: callId }], structured_content: { callId } },
    }),
    { headers: { "content-type": "application/json" } },
  );
}

test("parallel MCP App responses remain bound to their own tool call when they arrive reversed", async () => {
  const first = deferred<Response>();
  const second = deferred<Response>();
  globalThis.fetch = ((input: string | URL | Request) => {
    const href = String(input);
    return href.endsWith("/call-first") ? first.promise : second.promise;
  }) as typeof fetch;

  const firstLoad = loadMcpApp("conversation", "call-first");
  const secondLoad = loadMcpApp("conversation", "call-second");
  second.resolve(response("call-second"));
  const secondApp = await secondLoad;
  first.resolve(response("call-first"));
  const firstApp = await firstLoad;

  expect(secondApp.resource.uri).toBe("ui://example/call-second");
  expect(secondApp.result.structured_content).toEqual({ callId: "call-second" });
  expect(firstApp.resource.uri).toBe("ui://example/call-first");
  expect(firstApp.result.structured_content).toEqual({ callId: "call-first" });
});

test("the frame document permits scripts but blocks network access", () => {
  const document = sandboxDocument("<script>window.ready = true</script>");
  expect(document).toContain("script-src 'unsafe-inline'");
  expect(document).toContain("connect-src 'none'");
  expect(document).toContain("default-src 'none'");
  expect(document).toContain("navigate-to 'none'");
});
