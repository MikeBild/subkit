import { describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { conversations } from "../../db/schema/index.ts";
import { createAiConnection } from "../../llm/persistence/connections.ts";
import { replaceAiRoleRoute } from "../../llm/persistence/role-routes.ts";
import { handleConversationTool } from "./conversations.ts";
import {
  finishQueuedConversation,
  principal,
  setupConversationCapabilities,
  testDb,
} from "./tests/conversations-fixtures.ts";

setupConversationCapabilities();

async function configureChatRoute() {
  const actor = {
    tenant_id: principal.tenant_id,
    actor_type: "user" as const,
    actor_id: principal.id,
  };
  const openai = await createAiConnection(testDb.db, actor, {
    name: "OpenAI",
    kind: "openai",
    api_key: "fixture-mcp-openai-key",
  });
  const anthropic = await createAiConnection(testDb.db, actor, {
    name: "Anthropic",
    kind: "anthropic",
    api_key: "fixture-mcp-anthropic-key",
  });
  if (!openai || !anthropic) throw new Error("AI connection fixtures failed");
  expect(
    await replaceAiRoleRoute(testDb.db, actor, "chat", [
      { connection_id: openai.id, model: "gpt-6.2-astra" },
      { connection_id: anthropic.id, model: "claude-opus-5-5" },
    ]),
  ).toBe("saved");
}

function payload(result: Awaited<ReturnType<typeof handleConversationTool>>) {
  return JSON.parse(result.content[0]?.text ?? "{}") as Record<string, unknown>;
}

async function storedModel(conversation_id: string) {
  const [row] = await testDb.db
    .select({ model: conversations.model })
    .from(conversations)
    .where(eq(conversations.id, conversation_id));
  return row?.model ?? null;
}

describe("chat model choice over MCP", () => {
  test("start, append and get accept and report only configured chat models", async () => {
    await configureChatRoute();

    const refused = await handleConversationTool({
      db: testDb.db,
      principal,
      name: "conversation_start",
      args: { message: "Say hello.", model: "made-up-model" },
    });
    expect(refused.isError).toBe(true);
    expect(refused.content[0]?.text).toContain("conversation_model_not_configured");

    const started = await handleConversationTool({
      db: testDb.db,
      principal,
      name: "conversation_start",
      args: { message: "Say hello.", model: "claude-opus-5-5" },
    });
    expect(payload(started).status).toBe("working");
    const conversationId = payload(started).conversation_id as string;
    expect(await storedModel(conversationId)).toBe("claude-opus-5-5");
    await finishQueuedConversation(conversationId);

    const switchRefused = await handleConversationTool({
      db: testDb.db,
      principal,
      name: "conversation_append",
      args: { conversation_id: conversationId, message: "Again.", model: "made-up-model" },
    });
    expect(switchRefused.isError).toBe(true);
    expect(await storedModel(conversationId)).toBe("claude-opus-5-5");

    const switched = await handleConversationTool({
      db: testDb.db,
      principal,
      name: "conversation_append",
      args: { conversation_id: conversationId, message: "Again.", model: "gpt-6.2-astra" },
    });
    expect(payload(switched).conversation_id).toBe(conversationId);
    expect(await storedModel(conversationId)).toBe("gpt-6.2-astra");

    await finishQueuedConversation(conversationId);
    const read = await handleConversationTool({
      db: testDb.db,
      principal,
      name: "conversation_get",
      args: { conversation_id: conversationId },
    });
    expect(payload(read).model).toEqual({ id: "gpt-6.2-astra", name: "GPT-6.2 Astra" });
  });
});
