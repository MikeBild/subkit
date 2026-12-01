import { expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { conversationToolCalls } from "../../db/index.ts";
import { createTestDb } from "../../db/tests/setup.ts";
import { seedConversation, seedTenant } from "../../test-helpers/seed.ts";
import { seedMcpConnector } from "../client/test-fixtures.ts";
import { getMcpAppCall } from "./conversation-apps.ts";

test("a successful tool result can render only in its conversation with its originating connector", async () => {
  const ctx = await createTestDb("mcp-app-call");
  try {
    const { db } = ctx;
    const tenant = await seedTenant(db, { slug: "app-call", display_name: "MCP App" });
    const conversation = await seedConversation(db, { tenant_id: tenant.id });
    const other = await seedConversation(db, { tenant_id: tenant.id });
    const connector = await seedMcpConnector(db, {
      tenant_id: tenant.id,
      slug: "results",
      url: "https://results.example.test/mcp",
    });
    const output = {
      connector_id: connector.id,
      connector_slug: "results",
      remote_tool: "show",
      ok: true,
      content: [{ type: "text", text: "Result" }],
    };
    const [call] = await db
      .insert(conversationToolCalls)
      .values({
        tenant_id: tenant.id,
        conversation_id: conversation.id,
        tool: "mcp_results__show",
        input: {},
        output,
        outcome: "ok",
      })
      .returning();
    const read = (id: string) => getMcpAppCall(db, tenant.id, id, call!.id);
    expect(await read(conversation.id)).toMatchObject({ connector_id: connector.id, tool: "show" });
    expect(await read(other.id)).toBeNull();
    await db
      .update(conversationToolCalls)
      .set({ output: { ...output, connector_id: other.id } })
      .where(eq(conversationToolCalls.id, call!.id));
    expect(await read(conversation.id)).toBeNull();
  } finally {
    await ctx.cleanup();
  }
});
