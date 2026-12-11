import { afterAll, beforeAll, expect, test } from "bun:test";
import { createAiConnection } from "../../llm/persistence/connections.ts";
import { replaceAiRoleRoute } from "../../llm/persistence/role-routes.ts";
import { type McpTestSuite, startMcpTestSuite } from "./setup.ts";

let suite: McpTestSuite;
let gateway: ReturnType<typeof Bun.serve>;

beforeAll(async () => {
  suite = await startMcpTestSuite("template-relevance");
  // Control only the external embedding response; MCP, ranking and storage remain real.
  gateway = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const body = (await request.json()) as { input: string[] };
      return Response.json({
        data: body.input.map((text, index) => ({
          index,
          embedding:
            text === "Qzxvplmno"
              ? [0, 1, 0]
              : text === "collect money from a buyer"
                ? [1, 0, 0]
                : text.startsWith("Stripe.")
                  ? [0.8, 0.1, 0.59]
                  : text.startsWith("Jira.")
                    ? [0, 0.2, 0.98]
                    : [0, 0, 1],
        })),
      });
    },
  });
  const actor = {
    tenant_id: suite.http.tenantId,
    actor_type: "user" as const,
    actor_id: suite.http.userId,
  };
  const connection = await createAiConnection(suite.http.db, actor, {
    name: "Template relevance fixture",
    kind: "openai_compatible",
    base_url: new URL("/v1", gateway.url).href,
    api_key: "fixture-key",
  });
  if (!connection) throw new Error("Could not create fixture embedding connection");
  expect(
    await replaceAiRoleRoute(suite.http.db, actor, "embeddings", [
      { connection_id: connection.id, model: "template-relevance-fixture" },
    ]),
  ).toBe("saved");
}, 90_000);

afterAll(async () => {
  gateway?.stop(true);
  await suite?.cleanup();
}, 30_000);

test("bug #1343: unmatched vendor stays empty while exact and semantic MCP matches survive", async () => {
  const client = await suite.connect();
  const ask = async (query: string) => {
    const reply = await client.callTool({
      name: "suggest_connector_templates",
      arguments: { query, limit: 5 },
    });
    expect(reply.isError).not.toBe(true);
    const text = reply.content?.find((item) => item.type === "text");
    if (text?.type !== "text") throw new Error("Missing MCP response");
    const envelope = JSON.parse(text.text);
    return envelope.data ?? envelope;
  };
  const missing = await ask("Qzxvplmno");
  const exact = await ask("Stripe");
  const semantic = await ask("collect money from a buyer");
  expect(exact.templates.map((t: { slug: string }) => t.slug)).toContain("stripe");
  expect(semantic.templates.map((t: { slug: string }) => t.slug)).toEqual(["stripe"]);
  expect(missing.templates).toEqual([]);
  expect(missing.suggested).toBe(false);
}, 60_000);
