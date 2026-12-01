import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { type McpTestSuite, startMcpTestSuite } from "./setup.ts";

let suite: McpTestSuite;
let adminKey: string;
const protocol = "2026-07-28";

beforeAll(async () => {
  suite = await startMcpTestSuite("csv-pilot-http");
  adminKey = (await suite.issueApiKey(["mcp:admin", "file:write", "mcp:read"])).plaintext;
});
afterAll(async () => {
  await suite?.cleanup();
});

function meta() {
  return {
    "io.modelcontextprotocol/protocolVersion": protocol,
    "io.modelcontextprotocol/clientInfo": { name: "csv-pilot-test", version: "1" },
    "io.modelcontextprotocol/clientCapabilities": {
      extensions: { "io.modelcontextprotocol/files": { upload: { inline: true } } },
    },
  };
}

async function rpc(method: string, params: Record<string, unknown>) {
  return fetch(`${suite.http.baseUrl}/mcp`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${adminKey}`,
      accept: "application/json",
      "content-type": "application/json",
      "mcp-method": method,
      ...(typeof params.name === "string" ? { "mcp-name": params.name } : {}),
      "mcp-protocol-version": protocol,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: { ...params, _meta: meta() } }),
  });
}

describe("MCP CSV files pilot over HTTP", () => {
  test("lists and ingests only a digest-bound inline CSV for an opted-in request", async () => {
    const listed = await rpc("tools/list", {});
    expect(listed.status).toBe(200);
    const listBody = (await listed.json()) as { result: { tools: Array<{ name: string }> } };
    expect(listBody.result.tools.map((tool) => tool.name)).toContain("ingest_csv_file");

    const bytes = new TextEncoder().encode("name\nAda\n");
    const result = await rpc("tools/call", {
      name: "ingest_csv_file",
      arguments: {
        file: {
          id: "client-file",
          name: "people.csv",
          mimeType: "text/csv",
          size: bytes.byteLength,
          digest: `sha256:${createHash("sha256").update(bytes).digest("hex")}`,
          data: Buffer.from(bytes).toString("base64"),
        },
      },
    });
    expect(result.status).toBe(200);
    const body = (await result.json()) as {
      result?: { isError?: boolean; content?: Array<{ text?: string }> };
    };
    expect(body.result?.isError).not.toBe(true);
    expect(body.result?.content?.[0]?.text).toContain("file_id");
  });
});
