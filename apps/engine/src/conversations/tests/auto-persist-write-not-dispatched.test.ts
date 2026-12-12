import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import {
  conversationElicitations,
  conversations,
  conversationToolCalls,
} from "../../db/schema/index.ts";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";
import { TEST_HUMAN_ANSWER } from "../../test-helpers/answer-actor.ts";
import { seedTenant } from "../../test-helpers/seed.ts";
import { maybeAutoPersistFromElicitation } from "../persistence/auto-persist/index.ts";

let ctx: TestDb;
let tenant_id: string;

beforeAll(async () => {
  ctx = await createTestDb("auto_persist_wnd");
  tenant_id = (await seedTenant(ctx.db, { slug: "t-apw", display_name: "T-APW" })).id;
});

afterAll(async () => {
  await ctx.cleanup();
});

async function seedConversation(): Promise<string> {
  const [conv] = await ctx.db
    .insert(conversations)
    .values({ tenant_id, status: "awaiting_input" })
    .returning();
  return conv!.id;
}

async function insertConfirm(p: {
  conversation_id: string;
  input: Record<string, unknown>;
  output: Record<string, unknown>;
}) {
  const [row] = await ctx.db
    .insert(conversationElicitations)
    .values({
      tenant_id,
      conversation_id: p.conversation_id,
      tool_name: "ask_user_confirm",
      summary: "test carrier",
      input: p.input,
      output: p.output,
      status: "resolved",
    })
    .returning();
  return { id: row!.id, tool_name: row!.tool_name, input: row!.input };
}

describe("auto-persist — write_not_dispatched honest failure", () => {
  test("approved external_write confirm with NO commit_intent → synthetic write_not_dispatched", async () => {
    const conversation_id = await seedConversation();
    const elicitation = await insertConfirm({
      conversation_id,
      input: { question: "Confirm update_workflow", kind: "external_write" },
      output: { confirmed: true },
    });

    const dispatch = await maybeAutoPersistFromElicitation({
      answer_actor: TEST_HUMAN_ANSWER,
      tenant_id,
      conversation_id,
      actor_id: null,
      elicitation_output: { confirmed: true },
      elicitation,
      db: ctx.db,
    });

    expect(dispatch.dispatched).toBe(true);
    expect(dispatch.synthetic_result?.ok).toBe(false);
    expect(dispatch.synthetic_result?.error_code).toBe("write_not_dispatched");
    expect(dispatch.synthetic_result?.source).toBe("harness_auto_persist");

    const calls = await ctx.db
      .select()
      .from(conversationToolCalls)
      .where(eq(conversationToolCalls.conversation_id, conversation_id));
    expect(calls).toHaveLength(1);
    const out = calls[0]!.output as Record<string, unknown>;
    expect(out.error_code).toBe("write_not_dispatched");
    expect(out.source).toBe("harness_auto_persist");
  });

  test("approved save_workflow_draft-kind confirm with NO commit_intent → write_not_dispatched", async () => {
    const conversation_id = await seedConversation();
    const elicitation = await insertConfirm({
      conversation_id,
      input: { question: "Commit the workflow?", kind: "save_workflow_draft" },
      output: { approved: true },
    });

    const dispatch = await maybeAutoPersistFromElicitation({
      answer_actor: TEST_HUMAN_ANSWER,
      tenant_id,
      conversation_id,
      actor_id: null,
      elicitation_output: { approved: true },
      elicitation,
      db: ctx.db,
    });

    expect(dispatch.dispatched).toBe(true);
    expect(dispatch.synthetic_result?.error_code).toBe("write_not_dispatched");
  });

  test.each(["generic", "authorization"])(
    "AC-2: approved %s without intent does not dispatch",
    async (kind) => {
      const conversation_id = await seedConversation();
      const elicitation = await insertConfirm({
        conversation_id,
        input: { question: "Proceed?", kind },
        output: { confirmed: true },
      });

      const dispatch = await maybeAutoPersistFromElicitation({
        answer_actor: TEST_HUMAN_ANSWER,
        tenant_id,
        conversation_id,
        actor_id: null,
        elicitation_output: { confirmed: true },
        elicitation,
        db: ctx.db,
      });

      expect(dispatch.dispatched).toBe(false);
      const calls = await ctx.db
        .select()
        .from(conversationToolCalls)
        .where(eq(conversationToolCalls.conversation_id, conversation_id));
      expect(calls).toHaveLength(0);
    },
  );

  test.each(["external_write", "authorization"])(
    "declined %s without intent never dispatches",
    async (kind) => {
      const conversation_id = await seedConversation();
      const elicitation = await insertConfirm({
        conversation_id,
        input: { question: "Confirm update_workflow", kind },
        output: { confirmed: false },
      });

      const dispatch = await maybeAutoPersistFromElicitation({
        answer_actor: TEST_HUMAN_ANSWER,
        tenant_id,
        conversation_id,
        actor_id: null,
        elicitation_output: { confirmed: false },
        elicitation,
        db: ctx.db,
      });

      expect(dispatch.dispatched).toBe(false);
      const calls = await ctx.db
        .select()
        .from(conversationToolCalls)
        .where(eq(conversationToolCalls.conversation_id, conversation_id));
      expect(calls).toHaveLength(0);
    },
  );
});
