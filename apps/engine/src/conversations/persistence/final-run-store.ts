import { and, eq, inArray } from "drizzle-orm";
import { connectors, conversationElicitations, type Db } from "../../db/index.ts";
import { transitionConversation } from "./conversation-status.ts";
import { appendMessage, insertToolCall, updateToolCallOutput } from "./index.ts";

export async function insertFinalRunPick(
  db: Db,
  p: {
    tenant_id: string;
    conversation_id: string;
    question: string;
    summary: string;
    input: Record<string, unknown>;
  },
): Promise<string> {
  return db.transaction(async (tx) => {
    const messageId = await appendMessage(tx, p.tenant_id, p.conversation_id, "assistant", {
      text: p.question,
      fast_path: true,
    });
    const toolCallId = await insertToolCall(tx, {
      tenant_id: p.tenant_id,
      conversation_id: p.conversation_id,
      parent_message_id: messageId,
      tool: "ask_user_choice",
      input: p.input,
      approval_required: false,
    });
    const [pick] = await tx
      .insert(conversationElicitations)
      .values({
        tenant_id: p.tenant_id,
        conversation_id: p.conversation_id,
        tool_call_id: toolCallId,
        parent_message_id: messageId,
        tool_name: "ask_user_choice",
        summary: p.summary,
        input: p.input,
        status: "pending",
      })
      .returning({ id: conversationElicitations.id });
    if (!pick) throw new Error("final-run pick insert returned no row");
    await updateToolCallOutput(
      tx,
      toolCallId,
      { status: "awaiting_input", elicitation_id: pick.id },
      "pending",
    );
    await transitionConversation(tx, {
      tenant_id: p.tenant_id,
      conversation_id: p.conversation_id,
      to: "awaiting_input",
      set: { updated_at: new Date() },
    });
    return pick.id;
  });
}

export async function connectorNames(
  db: Db,
  tenant_id: string,
  ids: readonly string[],
): Promise<Array<{ id: string; name: string }>> {
  if (ids.length === 0) return [];
  return db
    .select({ id: connectors.id, name: connectors.display_name })
    .from(connectors)
    .where(and(eq(connectors.tenant_id, tenant_id), inArray(connectors.id, [...ids])));
}
