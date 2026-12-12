import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readUIMessageStream } from "ai";
import { and, eq } from "drizzle-orm";
import type { SubkitUIMessage } from "../../conversations/adapters/ui-message-stream.ts";
import {
  createElicitation,
  expireElicitationAndReactivate,
} from "../../conversations/elicitations.ts";
import { auditLog, conversationElicitations } from "../../db/schema/index.ts";
import { getMockProvider } from "../../llm/mock-provider.ts";
import { openedElicitation } from "../../test-helpers/elicitations.ts";
import { createJourneyCtx, JOURNEY_HOOK_TIMEOUT, type JourneyCtx, journeyFetch } from "./setup.ts";
import { collectFrameList } from "./sse.ts";

let ctx: JourneyCtx;

interface Card {
  id: string;
  kind: string;
  state: string;
  question: string | null;
  tool_call_id: string | null;
  elicitation_id: string | null;
  superseded_by: string | null;
  reason: string | null;
  answer: unknown;
}

interface ActBody {
  card: Card;
  replayed: boolean;
}

interface ErrorBody {
  code: string;
  details?: { card?: Card };
}

async function newConversation(): Promise<string> {
  const res = await journeyFetch(ctx, "/v1/conversations", {
    method: "POST",
    body: JSON.stringify({}),
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { conversation: { id: string } }).conversation.id;
}

async function ask(conversationId: string, step: { tool: string; args: Record<string, unknown> }) {
  getMockProvider().setConversePlan(conversationId, [step]);
  const res = await journeyFetch(ctx, `/v1/conversations/${conversationId}/messages`, {
    method: "POST",
    body: JSON.stringify({ message: "Bitte frag mich etwas" }),
  });
  expect([200, 202]).toContain(res.status);
  expect(((await res.json()) as { status: string }).status).toBe("awaiting_input");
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

async function decisionAudits(elicitationId: string): Promise<number> {
  const rows = await ctx.db
    .select({ action: auditLog.action })
    .from(auditLog)
    .where(and(eq(auditLog.tenant_id, ctx.tenantId), eq(auditLog.resource_id, elicitationId)));
  return rows.filter((row) => row.action !== "elicitation.requested").length;
}

beforeAll(async () => {
  ctx = await createJourneyCtx("chat-card-act");
}, JOURNEY_HOOK_TIMEOUT);

afterAll(async () => {
  if (ctx?.cleanup) await ctx.cleanup();
}, JOURNEY_HOOK_TIMEOUT);

describe("a chat card has one server state and one decision", () => {
  test("a question opens a card that the reload lists with its question", async () => {
    const id = await newConversation();
    await ask(id, {
      tool: "ask_user_choice",
      args: {
        question: "Welches Format?",
        options: [
          { value: "csv", label: "CSV" },
          { value: "pdf", label: "PDF" },
        ],
      },
    });
    const listed = await cards(id);
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ kind: "choice", state: "open", question: "Welches Format?" });
    expect(listed[0]?.tool_call_id).not.toBeNull();
    expect(listed[0]?.elicitation_id).toBe(listed[0]?.id ?? "");
  });

  test("an invalid recipient keeps the same form open for a corrected answer", async () => {
    const id = await newConversation();
    await ask(id, {
      tool: "ask_user_form",
      args: {
        question: "Which destination?",
        fields: [{ type: "text", name: "recipient", label: "Recipient", required: true }],
      },
    });
    const [before] = await cards(id);
    if (!before?.elicitation_id) throw new Error("Missing open recipient form");
    const submit = (recipient: string) =>
      act(id, before.id, { action: "answer", output: { values: { recipient } } });
    const rejected = await submit("recipient@example.test");
    expect(rejected.status).toBe(422);
    expect(await rejected.json()).toMatchObject({
      code: "elicitation_validation_failed",
      details: { elicitation_id: before.elicitation_id, field_errors: [{ name: "recipient" }] },
    });
    const [after] = await cards(id);
    expect(after).toMatchObject({
      id: before.id,
      elicitation_id: before.elicitation_id,
      state: "open",
      answer: null,
    });
    expect(await decisionAudits(before.elicitation_id)).toBe(0);
    getMockProvider().setConversePlan(id, []);
    const accepted = await submit("#operations");
    expect(accepted.status).toBe(200);
    expect((await cards(id))[0]).toMatchObject({
      id: before.id,
      elicitation_id: before.elicitation_id,
      state: "fulfilled",
      answer: { values: { recipient: "#operations" } },
    });
    expect(await decisionAudits(before.elicitation_id)).toBe(1);
  });

  test("a double click decides once and both clicks see the fulfilled card", async () => {
    const id = await newConversation();
    await ask(id, {
      tool: "ask_user_choice",
      args: {
        question: "Welches Ziel?",
        options: [
          { value: "mail", label: "Mail" },
          { value: "slack", label: "Slack" },
        ],
      },
    });
    const [card] = await cards(id);
    if (!card) throw new Error("no card");
    getMockProvider().setConversePlan(id, []);
    const body = { action: "answer", output: { value: "mail" } };
    const [first, second] = await Promise.all([act(id, card.id, body), act(id, card.id, body)]);
    expect([first.status, second.status]).toEqual([200, 200]);
    const results = [(await first.json()) as ActBody, (await second.json()) as ActBody];
    expect(results.filter((r) => r.replayed)).toHaveLength(1);
    const [after] = await cards(id);
    expect(after?.state).toBe("fulfilled");
    expect(after?.answer).toEqual({ value: "mail" });
    const [row] = await ctx.db
      .select()
      .from(conversationElicitations)
      .where(
        and(
          eq(conversationElicitations.tenant_id, ctx.tenantId),
          eq(conversationElicitations.id, card.id),
        ),
      );
    expect(row?.status).toBe("resolved");
    expect(await decisionAudits(card.id)).toBe(1);

    const replay = await act(id, card.id, body);
    expect(replay.status).toBe(200);
    expect(((await replay.json()) as ActBody).replayed).toBe(true);

    const other = await act(id, card.id, { action: "answer", output: { value: "slack" } });
    expect(other.status).toBe(409);
    const refused = (await other.json()) as ErrorBody;
    expect(refused.code).toBe("card_already_answered");
    expect(refused.details?.card?.state).toBe("fulfilled");
  });

  test("a new question supersedes the open card and the old card refuses clicks", async () => {
    const id = await newConversation();
    const opening = (question: string) =>
      createElicitation(
        {
          tenant_id: ctx.tenantId,
          conversation_id: id,
          tool_call_id: null,
          tool_name: "ask_user_text",
          summary: question,
          input: { question },
          actor_id: ctx.userId,
        },
        ctx.db,
      );
    const first = openedElicitation(await opening("What is the report called?"));
    const second = openedElicitation(await opening("Wohin soll er gehen?"));

    const listed = await cards(id);
    expect(listed.map((c) => [c.id, c.state, c.superseded_by])).toEqual([
      [first.id, "superseded", second.id],
      [second.id, "open", null],
    ]);
    const res = await act(id, first.id, { action: "answer", output: { value: "Wochenbericht" } });
    expect(res.status).toBe(409);
    const body = (await res.json()) as ErrorBody;
    expect(body.code).toBe("card_superseded");
    expect(body.details?.card?.superseded_by).toBe(second.id);
  });

  test("an expired card names its reason and refuses clicks", async () => {
    const id = await newConversation();
    const asked = openedElicitation(
      await createElicitation(
        {
          tenant_id: ctx.tenantId,
          conversation_id: id,
          tool_call_id: null,
          tool_name: "ask_user_text",
          summary: "Welcher Kanal?",
          input: { question: "Welcher Kanal?" },
          actor_id: ctx.userId,
        },
        ctx.db,
      ),
    );
    await expireElicitationAndReactivate(
      { tenant_id: ctx.tenantId, conversation_id: id, id: asked.id, reason: "prompt_expired" },
      ctx.db,
    );
    const [card] = await cards(id);
    expect(card).toMatchObject({ state: "expired", reason: "prompt_expired" });
    const res = await act(id, asked.id, { action: "answer", output: { value: "#ops" } });
    expect(res.status).toBe(409);
    expect(((await res.json()) as ErrorBody).code).toBe("card_expired");
  });

  test("cancel closes the card as cancelled", async () => {
    const id = await newConversation();
    await ask(id, { tool: "ask_user_text", args: { question: "Welcher Name?" } });
    const [card] = await cards(id);
    if (!card) throw new Error("no card");
    getMockProvider().setConversePlan(id, []);
    const res = await act(id, card.id, { action: "cancel" });
    expect(res.status).toBe(200);
    expect(((await res.json()) as ActBody).card.state).toBe("cancelled");
  });

  test("the old respond route stays an adapter that closes the same card", async () => {
    const id = await newConversation();
    await ask(id, { tool: "ask_user_text", args: { question: "Welcher Titel?" } });
    const [card] = await cards(id);
    if (!card) throw new Error("no card");
    getMockProvider().setConversePlan(id, []);
    const res = await journeyFetch(ctx, `/v1/conversations/${id}/elicitations/${card.id}/respond`, {
      method: "POST",
      body: JSON.stringify({ output: { value: "Monatsbericht" } }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("deprecation")).toBe("true");
    expect(res.headers.get("link")).toContain(`/cards/${card.id}/act`);
    const [after] = await cards(id);
    expect(after?.state).toBe("fulfilled");
    const replay = await act(id, card.id, {
      action: "answer",
      output: { value: "Monatsbericht" },
    });
    expect(replay.status).toBe(200);
    expect(((await replay.json()) as ActBody).replayed).toBe(true);
  });

  test("an unknown card is not found and a status-less action is refused", async () => {
    const id = await newConversation();
    const res = await act(id, "00000000-0000-4000-8000-000000000000", { action: "cancel" });
    expect(res.status).toBe(404);
    await ask(id, { tool: "ask_user_text", args: { question: "Welche Zeit?" } });
    const [card] = await cards(id);
    if (!card) throw new Error("no card");
    const wrong = await act(id, card.id, { action: "send" });
    expect(wrong.status).toBe(422);
    expect(((await wrong.json()) as ErrorBody).code).toBe("card_action_unsupported");
  });

  test("a reload resumes every card state from the stream, in the classic and the UI message format", async () => {
    const id = await newConversation();
    await ask(id, { tool: "ask_user_text", args: { question: "Erste Frage?" } });
    openedElicitation(
      await createElicitation(
        {
          tenant_id: ctx.tenantId,
          conversation_id: id,
          tool_call_id: null,
          tool_name: "ask_user_text",
          summary: "Zweite Frage?",
          input: { question: "Zweite Frage?" },
          actor_id: ctx.userId,
        },
        ctx.db,
      ),
    );
    const listed = await cards(id);
    expect(listed.map((c) => c.state)).toEqual(["superseded", "open"]);

    const classic = await journeyFetch(ctx, `/v1/conversations/${id}/stream`);
    expect(classic.status).toBe(200);
    const frames = await collectFrameList(classic, (all) =>
      all.some((frame) => frame.event === "completed"),
    );
    const replayed = frames
      .filter((frame) => frame.event === "data_part")
      .map((frame) => JSON.parse(frame.data ?? "{}") as { data_type: string; payload: Card })
      .filter((part) => part.data_type === "card")
      .map((part) => [part.payload.id, part.payload.state]);
    expect(replayed).toEqual(listed.map((c) => [c.id, c.state]));

    const ui = await journeyFetch(ctx, `/v1/conversations/${id}/stream?format=ui-message`);
    expect(ui.status).toBe(200);
    expect(ui.headers.get("x-vercel-ai-ui-message-stream")).toBe("v1");
    const stream = ui.body?.pipeThrough(new TextDecoderStream()).pipeThrough(
      new TransformStream<string, unknown>({
        transform(text, controller) {
          for (const line of text.split("\n")) {
            const data = line.startsWith("data: ") ? line.slice(6) : "";
            if (data && data !== "[DONE]") controller.enqueue(JSON.parse(data));
          }
        },
      }),
    ) as ReadableStream<never>;
    let last: SubkitUIMessage | undefined;
    for await (const message of readUIMessageStream<SubkitUIMessage>({ stream })) last = message;
    const resumed = (last?.parts ?? []).flatMap((part) =>
      part.type === "data-card" ? [[part.id, (part.data as { state?: unknown }).state]] : [],
    );
    expect(resumed).toEqual(listed.map((c) => [c.id, c.state]));
  });
});
