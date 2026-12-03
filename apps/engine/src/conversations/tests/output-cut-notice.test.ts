import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { OUTPUT_CUT_NOTICE } from "@shared/i18n/output-cut.ts";
import { and, asc, eq } from "drizzle-orm";
import { conversationMessages } from "../../db/schema/index.ts";
import { getMockProvider } from "../../llm/mock-provider.ts";
import { createConversation } from "../service/index.ts";
import {
  appendMessageWithTurn,
  type ConversationTestCtx,
  createConversationTestCtx,
} from "./setup.ts";

let ctx: ConversationTestCtx;

beforeAll(async () => {
  ctx = await createConversationTestCtx("output_cut_notice");
});

afterAll(async () => {
  await ctx.cleanup();
});

async function assistantTexts(finish?: "length") {
  const created = await createConversation(
    { tenant_id: ctx.tenant_id, actor_id: ctx.user_id },
    ctx.testDb.db,
  );
  const conversationId = created.conversation.id;
  getMockProvider().setConversePlan(conversationId, [
    { text: "Here is the first half of the long list", ...(finish ? { finish } : {}) },
  ]);
  await appendMessageWithTurn(
    {
      tenant_id: ctx.tenant_id,
      conversation_id: conversationId,
      actor_id: ctx.user_id,
      message: "Please list every step of the onboarding process",
    },
    ctx.testDb.db,
  );
  const rows = await ctx.testDb.db
    .select({ content: conversationMessages.content })
    .from(conversationMessages)
    .where(
      and(
        eq(conversationMessages.tenant_id, ctx.tenant_id),
        eq(conversationMessages.conversation_id, conversationId),
        eq(conversationMessages.role, "assistant"),
      ),
    )
    .orderBy(asc(conversationMessages.created_at));
  return rows.map((row) => (row.content as { text?: string }).text ?? "");
}

describe("an answer the model stopped at its length limit", () => {
  test("is followed by a notice that it is cut off and how to continue", async () => {
    const texts = await assistantTexts("length");
    expect(texts.at(-1)).toBe(OUTPUT_CUT_NOTICE.en);
    expect(texts).toContain("Here is the first half of the long list");
  });

  test("a complete answer gets no notice", async () => {
    const texts = await assistantTexts();
    expect(texts).not.toContain(OUTPUT_CUT_NOTICE.en);
  });
});
