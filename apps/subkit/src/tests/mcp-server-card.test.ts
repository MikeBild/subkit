import { expect, test } from "bun:test";
import { readEngineServerCard } from "../mcp-server-card.ts";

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
