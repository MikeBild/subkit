import { expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { auditLog, connectors } from "../../../db/schema/index.ts";
import { withSelfHostedDriverFetchForTests } from "../../../test-helpers/driver-fetch.ts";
import { dispatchTool } from "../../../tools/dispatcher.ts";
import { conversationToolProvider } from "../../../tools/providers/conversation.ts";
import { buildRegistry } from "../../../tools/registry.ts";
import { probeConnectorTool } from "../probe-connector.ts";
import {
  ctx,
  makeToolContext,
  seedProbeConnector,
  useProbeConnectorSetup,
} from "./probe-connector-fixtures.ts";

useProbeConnectorSetup();

for (const provider of [
  { base: "https://api.openai.com/v1", path: "/responses", field: "input" },
  { base: "https://api.anthropic.com/v1", path: "/messages", field: "messages" },
]) {
  test(`AC-2: probe exposes ${provider.path} contract without credentials or network`, async () => {
    const env = await seedProbeConnector({ slug: "renamed-ai", authType: "none" });
    await ctx.db
      .update(connectors)
      .set({ base_url: provider.base, auth_type: "bearer" })
      .where(eq(connectors.id, env.connector_id));
    let calls = 0;
    await withSelfHostedDriverFetchForTests(
      (async (_input: RequestInfo | URL, _init?: RequestInit) => {
        calls++;
        return new Response("Unavailable", { status: 421 });
      }) as typeof fetch,
      async () => {
        const result = await probeConnectorTool.execute(makeToolContext(env), {
          connector_slug: "renamed-ai",
          response_mode: "contract",
        });
        expect(result.ok).toBe(true);
        expect(result.data).toMatchObject({
          source: "recorded_template",
          live_verified: false,
          endpoints: [
            {
              method: "POST",
              path: provider.path,
              request_body_schema: { required: expect.arrayContaining(["model", provider.field]) },
            },
          ],
        });
        expect(JSON.stringify(result.data)).toContain("output_text_instructions");
        expect(calls).toBe(0);
        const entries = await ctx.db
          .select()
          .from(auditLog)
          .where(eq(auditLog.tenant_id, env.tenant_id));
        expect(
          entries.some(
            (entry) =>
              entry.action === "conversation.probe_connector" &&
              (entry.metadata as Record<string, unknown>).source === "recorded_template",
          ),
        ).toBe(true);
      },
    );
  });
}

test("AC-2: missing recorded contract is explicit and never falls back to a live call", async () => {
  const env = await seedProbeConnector({ slug: "openai", authType: "none" });
  const result = await probeConnectorTool.execute(makeToolContext(env), {
    connector_slug: "openai",
    response_mode: "contract",
  });
  expect(result.ok).toBe(false);
  expect(result.data).toMatchObject({ error: { code: "recorded_contract_unavailable" } });
});

test("AC-2: contract lookup keeps tenant isolation", async () => {
  const owner = await seedProbeConnector({ slug: "private-ai", authType: "none" });
  await ctx.db
    .update(connectors)
    .set({ base_url: "https://api.openai.com/v1" })
    .where(eq(connectors.id, owner.connector_id));
  const other = await seedProbeConnector({ slug: "other-ai", authType: "none" });
  const result = await probeConnectorTool.execute(makeToolContext(other), {
    connector_slug: "private-ai",
    response_mode: "contract",
  });
  expect(result.ok).toBe(false);
  expect(result.data).toMatchObject({ error: { code: "connector_not_found" } });
});

test("AC-2: recorded contract calls retain the per-conversation rate limit", async () => {
  const env = await seedProbeConnector({ slug: "bounded-ai", authType: "none" });
  await ctx.db
    .update(connectors)
    .set({ base_url: "https://api.openai.com/v1" })
    .where(eq(connectors.id, env.connector_id));
  const context = makeToolContext(env);
  for (let i = 0; i < 20; i++) {
    expect(
      (
        await probeConnectorTool.execute(context, {
          connector_slug: "bounded-ai",
          response_mode: "contract",
        })
      ).ok,
    ).toBe(true);
  }
  const result = await probeConnectorTool.execute(context, {
    connector_slug: "bounded-ai",
    response_mode: "contract",
  });
  expect(result.ok).toBe(false);
  expect(result.data).toMatchObject({ error: { code: "probe_rate_limited" } });
});

test("AC-2: MCP contract reads still enforce connector authorization", async () => {
  const env = await seedProbeConnector({ slug: "restricted-ai", authType: "none" });
  await ctx.db
    .update(connectors)
    .set({ base_url: "https://api.openai.com/v1" })
    .where(eq(connectors.id, env.connector_id));
  const result = await dispatchTool(
    {
      registry: buildRegistry([conversationToolProvider]),
      db: ctx.db,
      principal: {
        provider: "test",
        kind: "user",
        id: "11111111-1111-4111-8111-111111111111",
        tenant_id: env.tenant_id,
        roles: ["admin"],
        scopes: ["connector:read"],
        allowed_connectors: [],
      },
      mcpMode: "authoring",
      buildMcpStubCtx: () => makeToolContext(env),
    },
    {
      surface: "mcp",
      name: "probe_connector",
      args: { connector_slug: "restricted-ai", response_mode: "contract" },
    },
  );
  expect(result.status).toBe("error");
  if (result.status === "error") expect(result.error_code).toBe("policy_denied");
  expect(JSON.stringify(result)).not.toContain("request_body_schema");
});
