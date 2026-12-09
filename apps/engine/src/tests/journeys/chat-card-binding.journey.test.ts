import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { createElicitation } from "../../conversations/elicitations.ts";
import { conversationToolCalls } from "../../db/schema/index.ts";
import { getMockProvider } from "../../llm/mock-provider.ts";
import { openedElicitation } from "../../test-helpers/elicitations.ts";
import { createJourneyCtx, JOURNEY_HOOK_TIMEOUT, type JourneyCtx, journeyFetch } from "./setup.ts";

let ctx: JourneyCtx;

interface Card {
  id: string;
  state: string;
  tool_call_id: string | null;
}

interface ErrorBody {
  code: string;
  details?: { pending_elicitation?: { id?: string }; typed_answer?: Record<string, unknown> };
}

async function newConversation(): Promise<string> {
  const res = await journeyFetch(ctx, "/v1/conversations", {
    method: "POST",
    body: JSON.stringify({}),
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { conversation: { id: string } }).conversation.id;
}

function send(conversationId: string, message: string) {
  return journeyFetch(ctx, `/v1/conversations/${conversationId}/messages`, {
    method: "POST",
    body: JSON.stringify({ message }),
  });
}

async function cards(conversationId: string): Promise<Card[]> {
  const res = await journeyFetch(ctx, `/v1/conversations/${conversationId}/cards`);
  expect(res.status).toBe(200);
  return ((await res.json()) as { cards: Card[] }).cards;
}

function act(conversationId: string, cardId: string, body: Record<string, unknown>) {
  return journeyFetch(ctx, `/v1/conversations/${conversationId}/cards/${cardId}/act`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

async function confirmationOf(toolCallId: string) {
  const [row] = await ctx.db
    .select({
      state: conversationToolCalls.confirmation_state,
      data: conversationToolCalls.confirmation_data,
    })
    .from(conversationToolCalls)
    .where(
      and(
        eq(conversationToolCalls.tenant_id, ctx.tenantId),
        eq(conversationToolCalls.id, toolCallId),
      ),
    );
  return row;
}

beforeAll(async () => {
  ctx = await createJourneyCtx("chat-card-binding");
}, JOURNEY_HOOK_TIMEOUT);

afterAll(async () => {
  if (ctx?.cleanup) await ctx.cleanup();
}, JOURNEY_HOOK_TIMEOUT);

describe("an answer binds to exactly the card and tool call it belongs to", () => {
  test("a question without a tool call never confirms an older call of the same tool", async () => {
    const id = await newConversation();
    getMockProvider().setConversePlan(id, [
      { tool: "ask_user_text", args: { question: "What is the report called?" } },
    ]);
    expect([200, 202]).toContain((await send(id, "Lege einen Bericht an")).status);
    const [asked] = await cards(id);
    if (!asked?.tool_call_id) throw new Error("no tool-call card");
    getMockProvider().setConversePlan(id, []);
    expect(
      (await act(id, asked.id, { action: "answer", output: { value: "Wochenbericht" } })).status,
    ).toBe(200);
    const before = await confirmationOf(asked.tool_call_id);
    expect(before?.data).toMatchObject({ elicitation_id: asked.id });

    const loose = openedElicitation(
      await createElicitation(
        {
          tenant_id: ctx.tenantId,
          conversation_id: id,
          tool_call_id: null,
          tool_name: "ask_user_text",
          summary: "Which recipient?",
          input: { question: "Which recipient?" },
          actor_id: ctx.userId,
        },
        ctx.db,
      ),
    );
    getMockProvider().setConversePlan(id, []);
    expect(
      (await act(id, loose.id, { action: "answer", output: { value: "team@firma.de" } })).status,
    ).toBe(200);
    const after = await confirmationOf(asked.tool_call_id);
    expect(after?.data).toMatchObject({ elicitation_id: asked.id });
    expect(after?.state).toBe(before?.state ?? null);
  });

  test("a typed ja names the one open card and its answer, which the card act then applies", async () => {
    const id = await newConversation();
    getMockProvider().setConversePlan(id, [
      {
        tool: "ask_user_confirm",
        args: { question: "Soll ich den Bericht anlegen?", kind: "generic" },
      },
    ]);
    expect([200, 202]).toContain((await send(id, "Lege einen Bericht an")).status);
    const [open] = await cards(id);
    if (!open) throw new Error("no card");
    expect(open.state).toBe("open");

    const typed = await send(id, "ja");
    expect(typed.status).toBe(409);
    const blocked = (await typed.json()) as ErrorBody;
    expect(blocked.code).toBe("pending_elicitation_blocked");
    expect(blocked.details?.pending_elicitation?.id).toBe(open.id);
    expect(blocked.details?.typed_answer).toEqual({ confirmed: true });

    getMockProvider().setConversePlan(id, []);
    const answered = await act(id, open.id, {
      action: "answer",
      output: blocked.details?.typed_answer ?? {},
    });
    expect(answered.status).toBe(200);
    const [after] = await cards(id);
    expect(after?.state).toBe("fulfilled");
  });

  test("a typed ja without an open card is an ordinary message and decides nothing", async () => {
    const id = await newConversation();
    getMockProvider().setConversePlan(id, []);
    const res = await send(id, "ja");
    expect([200, 202]).toContain(res.status);
    expect(await cards(id)).toEqual([]);
  });
});
