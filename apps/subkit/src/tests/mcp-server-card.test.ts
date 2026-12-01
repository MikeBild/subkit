import { expect, test } from "bun:test";
import { publicServerCardUrl, readEngineServerCard } from "../mcp-server-card.ts";

test("public discovery preserves the engine path and omits credentials", async () => {
  let request: Request | undefined;
  const card = await readEngineServerCard(
    "https://engine.example.test/base/?key=private",
    async (url, init) => {
      request = new Request(url, init);
      return Response.json({ name: "test.example/engine" });
    },
  );
  expect(card.name).toBe("test.example/engine");
  expect(request?.url).toBe("https://engine.example.test/base/mcp/server-card");
  expect(request?.headers.has("authorization")).toBe(false);
  expect(request?.redirect).toBe("error");
});

test("discovery bounds chunked cards without a content length", async () => {
  await expect(
    readEngineServerCard(
      "https://engine.example.test",
      async () => new Response(new Uint8Array(65537)),
    ),
  ).rejects.toThrow("64 KiB");
});

test("public discovery accepts an HTTP saved profile and retains its reverse-proxy base", () => {
  expect(publicServerCardUrl("http://localhost:3000/subkit/").toString()).toBe(
    "http://localhost:3000/subkit/mcp/server-card",
  );
});

test("discovery preserves the configured authority even for a double-slash base path", () => {
  const endpoint = publicServerCardUrl(
    "https://engine.example.test:8443//proxy.test/a%3Fb?key=private#token",
  );
  expect(endpoint.href).toBe("https://engine.example.test:8443//proxy.test/a%3Fb/mcp/server-card");
});

test("public discovery refuses non-HTTP(S) profile URLs before any request", async () => {
  let called = false;
  await expect(
    readEngineServerCard("file:///private/config.json", async () => {
      called = true;
      return Response.json({ name: "never" });
    }),
  ).rejects.toThrow(/http\(s\)/i);
  expect(called).toBe(false);
});

test("public discovery refuses credentials embedded in a saved profile", async () => {
  let called = false;
  await expect(
    readEngineServerCard("https://token@example.test/base", async () => {
      called = true;
      return Response.json({ name: "never" });
    }),
  ).rejects.toThrow("must not contain credentials");
  expect(called).toBe(false);
});
