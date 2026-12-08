import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { auditLog, conversationMessages, intakeItems } from "../../db/schema/index.ts";
import { getMockProvider } from "../../llm/mock-provider.ts";
import { createJourneyCtx, JOURNEY_HOOK_TIMEOUT, type JourneyCtx, journeyFetch } from "./setup.ts";

let ctx: JourneyCtx;

interface Card {
  id: string;
  kind: string;
  state: string;
  question: string | null;
  input: {
    kind?: string;
    report?: {
      problem: string;
      context: Record<string, string>;
      diagnostics: { recent_errors?: Array<{ code: string }> };
    };
  } | null;
  payload: Record<string, unknown>;
}

const RUN_ID = "5f0c1a7e-4b7d-4c1e-9a55-2f1f3c9d8e01";

async function newConversation(): Promise<string> {
  const res = await journeyFetch(ctx, "/v1/conversations", {
    method: "POST",
    body: JSON.stringify({}),
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { conversation: { id: string } }).conversation.id;
}

async function reportProblem(conversationId: string, problem: string): Promise<Card> {
  getMockProvider().setConversePlan(conversationId, [
    {
      tool: "report_problem",
      args: { problem, error_code: "connector_timeout", run_id: RUN_ID },
    },
  ]);
  const res = await journeyFetch(ctx, `/v1/conversations/${conversationId}/messages`, {
    method: "POST",
    body: JSON.stringify({ message: "This does not work, please contact support" }),
  });
  expect([200, 202]).toContain(res.status);
  const support = (await cards(conversationId)).find((card) => card.kind === "support");
  if (!support) throw new Error("no support card");
  return support;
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

function reply(intakeItemId: string, body: Record<string, unknown>) {
  return journeyFetch(ctx, `/v1/support/requests/${intakeItemId}/replies`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

async function supportItems() {
  return ctx.db
    .select({
      id: intakeItems.id,
      body: intakeItems.body,
      client_request_id: intakeItems.client_request_id,
    })
    .from(intakeItems)
    .where(and(eq(intakeItems.tenant_id, ctx.tenantId), eq(intakeItems.category, "support")));
}

beforeAll(async () => {
  ctx = await createJourneyCtx("support-from-chat");
}, JOURNEY_HOOK_TIMEOUT);

afterAll(async () => {
  if (ctx?.cleanup) await ctx.cleanup();
}, JOURNEY_HOOK_TIMEOUT);

describe("a support request runs entirely in the chat", () => {
  let conversationId = "";
  let intakeItemId = "";

  test("report_problem prepares a prefilled, redacted card and sends nothing", async () => {
    conversationId = await newConversation();
    const card = await reportProblem(
      conversationId,
      "The run stops, write to me at max@example.com",
    );
    expect(card.state).toBe("open");
    expect(card.input?.kind).toBe("support_report");
    const report = card.input?.report;
    expect(report?.problem).not.toContain("max@example.com");
    expect(report?.context).toMatchObject({
      conversation_id: conversationId,
      error_code: "connector_timeout",
      run_id: RUN_ID,
    });
    expect(report?.context.turn_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(report?.diagnostics.recent_errors?.[0]?.code).toBe("connector_timeout");
    expect(await supportItems()).toEqual([]);
  });

  test("send files one support item in the inbox and opens a status card; a second click replays", async () => {
    const [card] = (await cards(conversationId)).filter((c) => c.kind === "support");
    if (!card) throw new Error("no support card");
    getMockProvider().setConversePlan(conversationId, []);
    const sent = await act(conversationId, card.id, { action: "send" });
    if (sent.status !== 200) throw new Error(await sent.text());
    const again = await act(conversationId, card.id, { action: "send" });
    expect(again.status).toBe(200);
    expect(((await again.json()) as { replayed: boolean }).replayed).toBe(true);

    const items = await supportItems();
    expect(items).toHaveLength(1);
    expect(items[0]?.client_request_id).toBe(card.id);
    expect(items[0]?.body).toContain(`conversation_id: ${conversationId}`);
    expect(items[0]?.body).toContain("error_code: connector_timeout");
    intakeItemId = items[0]?.id ?? "";

    const listed = await cards(conversationId);
    expect(listed.find((c) => c.id === card.id)?.state).toBe("fulfilled");
    const status = listed.find((c) => c.kind === "status");
    expect(status?.state).toBe("open");
    expect(status?.payload).toMatchObject({
      support_status: "sent",
      intake_item_id: intakeItemId,
      support_card_id: card.id,
    });
  });

  test("the support reply moves the status forward and arrives as a message in the same conversation", async () => {
    const working = await reply(intakeItemId, { status: "in_progress" });
    expect(working.status).toBe(200);
    expect(((await working.json()) as { card: Card }).card.payload.support_status).toBe(
      "in_progress",
    );

    const text = "We fixed the timeout, please start the run again.";
    const answered = await reply(intakeItemId, { status: "answered", message: text });
    expect(answered.status).toBe(200);
    const body = (await answered.json()) as { card: Card; message_id: string };
    expect(body.card).toMatchObject({
      state: "fulfilled",
      payload: { support_status: "answered" },
    });

    const [message] = await ctx.db
      .select({ role: conversationMessages.role, content: conversationMessages.content })
      .from(conversationMessages)
      .where(
        and(
          eq(conversationMessages.tenant_id, ctx.tenantId),
          eq(conversationMessages.id, body.message_id),
        ),
      );
    expect(message?.role).toBe("assistant");
    expect(message?.content).toMatchObject({ text, author: "support" });

    const backwards = await reply(intakeItemId, { status: "in_progress" });
    expect(((await backwards.json()) as { card: Card }).card.payload.support_status).toBe(
      "answered",
    );
    const audits = await ctx.db
      .select({ action: auditLog.action })
      .from(auditLog)
      .where(and(eq(auditLog.tenant_id, ctx.tenantId), eq(auditLog.resource_id, intakeItemId)));
    expect(audits.map((a) => a.action)).toContain("support.replied");
  });

  test("dismiss closes the card and files nothing", async () => {
    const id = await newConversation();
    const card = await reportProblem(id, "The preview does not load");
    getMockProvider().setConversePlan(id, []);
    const res = await act(id, card.id, { action: "dismiss" });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { card: Card }).card.state).toBe("cancelled");
    expect(await supportItems()).toHaveLength(1);
  });

  test("a reply to an unknown request is not found", async () => {
    const res = await reply("00000000-0000-4000-8000-000000000000", { status: "in_progress" });
    expect(res.status).toBe(404);
  });
});
