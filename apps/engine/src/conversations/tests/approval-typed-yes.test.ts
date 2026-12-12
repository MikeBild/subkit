import { afterAll, beforeAll, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { conversationElicitations } from "../../db/schema/index.ts";
import { cardsOf } from "../cards/act.ts";
import { PendingElicitationBlockedError } from "../errors.ts";
import { getConversation } from "../service/index.ts";
import {
  appendMessageWithTurn,
  type ConversationTestCtx,
  createConversationTestCtx,
  createConversationWithTurn,
  respondElicitationForTest,
} from "./setup.ts";

let ctx: ConversationTestCtx;

beforeAll(async () => {
  ctx = await createConversationTestCtx("approval-typed-yes");
});

afterAll(async () => {
  await ctx.cleanup();
});

test("a typed yes is routed to the one open save card instead of asking again", async () => {
  const outcome = await createConversationWithTurn(
    {
      tenant_id: ctx.tenant_id,
      actor_id: ctx.user_id,
      connector_id: ctx.connector_id,
      initial_message: "list users",
      ask_before_writing: true,
    },
    ctx.testDb.db,
  );
  const elicitationId = outcome.result.pending_elicitation_id;
  if (!elicitationId) throw new Error("no elicitation id");

  const typed = await appendMessageWithTurn(
    {
      tenant_id: ctx.tenant_id,
      conversation_id: outcome.conversation.id,
      actor_id: ctx.user_id,
      message: "ja, speichern",
      ask_before_writing: true,
    },
    ctx.testDb.db,
  ).catch((error: unknown) => error);
  expect(typed).toBeInstanceOf(PendingElicitationBlockedError);
  expect(typed instanceof PendingElicitationBlockedError && typed.pending_elicitation.id).toBe(
    elicitationId,
  );
  expect(typed instanceof PendingElicitationBlockedError && typed.typed_answer).toEqual({
    confirmed: true,
  });
  const scope = { tenant_id: ctx.tenant_id, conversation_id: outcome.conversation.id };
  expect((await cardsOf(ctx.testDb.db, scope)).map((card) => [card.id, card.state])).toEqual([
    [elicitationId, "open"],
  ]);

  const rows = await ctx.testDb.db
    .select()
    .from(conversationElicitations)
    .where(eq(conversationElicitations.conversation_id, outcome.conversation.id));
  const original = rows.find((row) => row.id === elicitationId);
  expect(original?.status).toBe("pending");
  expect(original?.output).toBeNull();
  expect(rows.filter((row) => row.status === "pending").map((row) => row.id)).toEqual([
    elicitationId,
  ]);
  expect(rows.some((row) => row.decision_reason === "superseded_by_new_elicitation")).toBe(false);
  const detail = await getConversation(ctx.tenant_id, outcome.conversation.id, ctx.testDb.db);
  expect(detail?.conversation.target_workflow_id).toBeNull();

  const approved = await respondElicitationForTest(
    {
      tenant_id: ctx.tenant_id,
      conversation_id: outcome.conversation.id,
      elicitation_id: elicitationId,
      actor_id: ctx.user_id,
      ask_before_writing: true,
      output: { confirmed: true },
    },
    ctx.testDb.db,
  );
  expect(approved.result.pending_elicitation_id).toBeUndefined();
  const decided = await ctx.testDb.db
    .select()
    .from(conversationElicitations)
    .where(eq(conversationElicitations.conversation_id, outcome.conversation.id));
  expect(decided.map((row) => [row.id, row.status, row.output])).toEqual([
    [elicitationId, "resolved", { confirmed: true }],
  ]);
  expect((await cardsOf(ctx.testDb.db, scope)).map((card) => [card.id, card.state])).toEqual([
    [elicitationId, "fulfilled"],
  ]);
  const saved = await getConversation(ctx.tenant_id, outcome.conversation.id, ctx.testDb.db);
  expect(saved?.conversation.target_workflow_id).not.toBeNull();
});
