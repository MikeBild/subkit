import { describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { conversations } from "../../db/schema/index.ts";
import { handleConversationTool } from "./conversations.ts";
import {
  finishQueuedConversation,
  principal,
  setupConversationCapabilities,
  testDb,
} from "./tests/conversations-fixtures.ts";

setupConversationCapabilities();

const workflowId = "44444444-4444-4444-8444-444444444444";

function payload(result: Awaited<ReturnType<typeof handleConversationTool>>) {
  return JSON.parse(result.content[0]?.text ?? "{}") as Record<string, unknown>;
}

async function openChat(status: "active" | "awaiting_input") {
  const [row] = await testDb.db
    .insert(conversations)
    .values({
      tenant_id: principal.tenant_id,
      owner_id: principal.id,
      target_workflow_id: workflowId,
      title: "Change the weekly report",
      status,
    })
    .returning({ id: conversations.id });
  return row!.id;
}

describe("one conversation per workflow over MCP", () => {
  test("a second start about the same workflow points to the open conversation", async () => {
    const existing = await openChat("awaiting_input");

    const refused = await handleConversationTool({
      db: testDb.db,
      principal,
      name: "conversation_start",
      args: { message: "Remove the confidential flag.", workflow_id: workflowId },
    });
    expect(refused.isError).toBe(true);
    expect(payload(refused)).toMatchObject({
      code: "conversation_exists",
      existing_conversation_id: existing,
      existing_status: "awaiting_input",
      next_best_actions: ["conversation_append", "conversation_get"],
    });

    const suggested = await handleConversationTool({
      db: testDb.db,
      principal,
      name: "suggest_related_conversations",
      args: { message: "Remove the confidential flag.", workflow_id: workflowId },
    });
    expect(payload(suggested).suggestions).toEqual([
      {
        conversation_id: existing,
        title: "Change the weekly report",
        status: "awaiting_input",
        match: "same_workflow",
        cosine: null,
      },
    ]);

    const forced = await handleConversationTool({
      db: testDb.db,
      principal,
      name: "conversation_start",
      args: {
        message: "Start over separately.",
        workflow_id: workflowId,
        force_new: true,
      },
    });
    expect(forced.isError).toBe(false);
    const forcedId = payload(forced).conversation_id as string;
    expect(forcedId).not.toBe(existing);
    await finishQueuedConversation(forcedId);

    await testDb.db
      .update(conversations)
      .set({ status: "committed" })
      .where(eq(conversations.target_workflow_id, workflowId));
    const fresh = await handleConversationTool({
      db: testDb.db,
      principal,
      name: "conversation_start",
      args: { message: "Change it again.", workflow_id: workflowId },
    });
    expect(fresh.isError).toBe(false);
    await finishQueuedConversation(payload(fresh).conversation_id as string);
  });
});
