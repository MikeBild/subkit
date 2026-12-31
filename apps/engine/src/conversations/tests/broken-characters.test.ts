import { beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import {
  conversationMessages,
  conversations,
  conversationToolCalls,
} from "../../db/schema/index.ts";
import { createLlmTestCtx, type LlmTestCtx } from "../../llm/tests/setup.ts";
import {
  appendMessage,
  insertToolCall,
  updateMessageContent,
  updateToolCallOutput,
} from "../persistence/index.ts";

const BROKEN = `done ${"😀".slice(0, 1)}\u0000`;
const READABLE = "done \uFFFD\uFFFD";

let ctx: LlmTestCtx;
let conversation_id: string;

beforeAll(async () => {
  ctx = await createLlmTestCtx("broken-characters");
  const [conversation] = await ctx.testDb.db
    .insert(conversations)
    .values({ tenant_id: ctx.tenant_id, status: "active" })
    .returning({ id: conversations.id });
  conversation_id = conversation!.id;
});

async function contentOf(id: string): Promise<unknown> {
  const [row] = await ctx.testDb.db
    .select({ content: conversationMessages.content })
    .from(conversationMessages)
    .where(eq(conversationMessages.id, id));
  return row?.content;
}

describe("conversation rows with characters Postgres refuses", () => {
  test("the result of a finished tool call is kept", async () => {
    const db = ctx.testDb.db;
    const id = await insertToolCall(db, {
      tenant_id: ctx.tenant_id,
      conversation_id,
      tool: "call_connector",
      input: {},
      approval_required: true,
    });
    await updateToolCallOutput(db, id, { ok: true, [BROKEN]: [BROKEN] }, "ok");
    const [row] = await db
      .select({ output: conversationToolCalls.output, outcome: conversationToolCalls.outcome })
      .from(conversationToolCalls)
      .where(eq(conversationToolCalls.id, id));
    expect(row).toEqual({ output: { ok: true, [READABLE]: [READABLE] }, outcome: "ok" });
  });

  test("tool and assistant messages are kept, also when an answer is extended", async () => {
    const db = ctx.testDb.db;
    const tool = await appendMessage(db, ctx.tenant_id, conversation_id, "tool", {
      output: BROKEN,
    });
    expect(await contentOf(tool)).toEqual({ output: READABLE });
    const reply = await appendMessage(db, ctx.tenant_id, conversation_id, "assistant", {
      text: BROKEN,
    });
    expect(await contentOf(reply)).toEqual({ text: READABLE });
    await updateMessageContent(db, reply, { text: `${BROKEN}!` });
    expect(await contentOf(reply)).toEqual({ text: `${READABLE}!` });
  });
});
