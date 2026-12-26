import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  connectors,
  conversationElicitations,
  conversationMessages,
  conversations,
  type Db,
  type Executor,
  workflows,
  workflowsSchedules,
} from "../../db/index.ts";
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

export async function insertFinalRunCard(
  db: Executor,
  p: {
    tenant_id: string;
    conversation_id: string;
    id?: string;
    text: string;
    summary: string;
    input: Record<string, unknown>;
  },
): Promise<{ elicitation_id: string; tool_call_id: string; message_id: string }> {
  return db.transaction(async (tx) => {
    const messageId = await appendMessage(tx, p.tenant_id, p.conversation_id, "assistant", {
      text: p.text,
      fast_path: true,
    });
    const toolCallId = await insertToolCall(tx, {
      tenant_id: p.tenant_id,
      conversation_id: p.conversation_id,
      parent_message_id: messageId,
      tool: "ask_user_confirm",
      input: p.input,
      approval_required: false,
    });
    const [card] = await tx
      .insert(conversationElicitations)
      .values({
        ...(p.id ? { id: p.id } : {}),
        tenant_id: p.tenant_id,
        conversation_id: p.conversation_id,
        tool_call_id: toolCallId,
        parent_message_id: messageId,
        tool_name: "ask_user_confirm",
        summary: p.summary,
        input: p.input,
        status: "pending",
      })
      .returning({ id: conversationElicitations.id });
    if (!card) throw new Error("final-run card insert returned no row");
    await updateToolCallOutput(
      tx,
      toolCallId,
      { status: "awaiting_input", elicitation_id: card.id },
      "pending",
    );
    await transitionConversation(tx, {
      tenant_id: p.tenant_id,
      conversation_id: p.conversation_id,
      to: "active",
      from: ["committed"],
    });
    await transitionConversation(tx, {
      tenant_id: p.tenant_id,
      conversation_id: p.conversation_id,
      to: "awaiting_input",
      set: { updated_at: new Date() },
    });
    return { elicitation_id: card.id, tool_call_id: toolCallId, message_id: messageId };
  });
}

export async function lockSetupSampleFinalRun(
  db: Executor,
  p: { tenant_id: string; conversation_id: string },
): Promise<void> {
  await db.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`setup-sample-final-card:${p.tenant_id}:${p.conversation_id}`}, 0))`,
  );
}

export async function bindSetupSampleFinalRun(
  db: Executor,
  p: { tenant_id: string; conversation_id: string; workflow_id: string },
): Promise<boolean> {
  const [target] = await db
    .select({ target_workflow_id: conversations.target_workflow_id })
    .from(conversations)
    .where(and(eq(conversations.tenant_id, p.tenant_id), eq(conversations.id, p.conversation_id)))
    .limit(1);
  if (target?.target_workflow_id && target.target_workflow_id !== p.workflow_id) return false;
  if (!target?.target_workflow_id)
    await db
      .update(conversations)
      .set({ target_workflow_id: p.workflow_id, updated_at: new Date() })
      .where(
        and(eq(conversations.tenant_id, p.tenant_id), eq(conversations.id, p.conversation_id)),
      );
  return true;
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

export async function workflowStillNew(
  db: Db,
  tenant_id: string,
  workflow_id: string | null,
): Promise<boolean> {
  if (!workflow_id) return true;
  return (await workflowCurrentVersionId(db, tenant_id, workflow_id)) === null;
}

export async function workflowCurrentVersionId(
  db: Db,
  tenant_id: string,
  workflow_id: string,
): Promise<string | null> {
  const [row] = await db
    .select({ current: workflows.current_version_id })
    .from(workflows)
    .where(
      and(
        eq(workflows.tenant_id, tenant_id),
        eq(workflows.id, workflow_id),
        isNull(workflows.deleted_at),
      ),
    )
    .limit(1);
  return row?.current ?? null;
}

export async function conversationWorkflowTarget(
  db: Db,
  tenant_id: string,
  conversation_id: string,
): Promise<string | null> {
  const [row] = await db
    .select({ target: conversations.target_workflow_id })
    .from(conversations)
    .where(and(eq(conversations.tenant_id, tenant_id), eq(conversations.id, conversation_id)))
    .limit(1);
  return row?.target ?? null;
}

export async function rewriteFinalRunCardText(
  db: Db,
  p: { tenant_id: string; conversation_id: string; message_id: string; text: string },
): Promise<void> {
  await db
    .update(conversationMessages)
    .set({ content: { text: p.text, fast_path: true } })
    .where(
      and(
        eq(conversationMessages.tenant_id, p.tenant_id),
        eq(conversationMessages.conversation_id, p.conversation_id),
        eq(conversationMessages.id, p.message_id),
        eq(conversationMessages.role, "assistant"),
      ),
    );
}

export async function holdsDraftSchedule(
  db: Executor,
  tenant_id: string,
  conversation_id: string,
): Promise<boolean> {
  const [row] = await db
    .select({ id: workflowsSchedules.id })
    .from(workflowsSchedules)
    .where(
      and(
        eq(workflowsSchedules.tenant_id, tenant_id),
        eq(workflowsSchedules.draft_conversation_id, conversation_id),
      ),
    )
    .limit(1);
  return row !== undefined;
}
