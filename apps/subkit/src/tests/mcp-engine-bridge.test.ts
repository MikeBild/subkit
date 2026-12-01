import { expect, test } from "bun:test";
import { PassThrough } from "node:stream";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { bridgeTransports } from "../mcp-engine-bridge.ts";

test("stdio discovery reaches the engine with the caller's capabilities and routing headers", async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  const local = new StdioServerTransport(input, output);
  const meta = {
    "io.modelcontextprotocol/protocolVersion": "2026-07-28",
    "io.modelcontextprotocol/clientCapabilities": { extensions: {} },
  };
  const message = { jsonrpc: "2.0", id: 8, method: "server/discover", params: { _meta: meta } };
  let request: Request | undefined;
  const upstream = new StreamableHTTPClientTransport(new URL("https://engine.example.test/mcp"), {
    fetch: async (url, init) => {
      request = new Request(url, init);
      return Response.json({
        jsonrpc: "2.0",
        id: 8,
        result: { resultType: "complete", capabilities: {} },
      });
    },
  });
  await bridgeTransports(local, upstream);
  try {
    const frame = new Promise<string>((resolve) =>
      output.once("data", (chunk: Buffer) => resolve(chunk.toString())),
    );
    input.write(`${JSON.stringify(message)}\n`);
    expect(JSON.parse(await frame)).toMatchObject({ id: 8, result: { resultType: "complete" } });
    expect(request!.headers.get("mcp-method")).toBe("server/discover");
    expect(await request!.json()).toEqual(message);
  } finally {
    await upstream.close();
    await local.close();
  }
});
