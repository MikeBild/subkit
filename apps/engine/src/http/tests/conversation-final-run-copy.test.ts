import { afterAll, beforeAll, expect, test } from "bun:test";
import { FINAL_RUN_CARD_COPY } from "@shared/i18n/final-run-pick.ts";
import { and, asc, eq, sql } from "drizzle-orm";
import type { PgBoss } from "pg-boss";
import {
  createEmptyDraftDocument,
  withLatestPreview,
  withWorkflowInspection,
} from "../../conversations/authoring-state/index.ts";
import { appendSnapshot } from "../../conversations/draft.ts";
import { cancelConversationTurns } from "../../conversations/turns.ts";
import {
  conversationElicitations,
  conversationMessages,
  conversations,
  externalApprovalPolicies,
  workflows,
} from "../../db/schema/index.ts";
import { getMockProvider, resetMockProvider } from "../../llm/mock-provider.ts";
import { createBoss, disposeBoss } from "../../queue/index.ts";
import { testEnv } from "../../test-helpers/determinism/env.ts";
import { buildDefaultRegistry, createApp } from "../server.ts";
import { browserSessionHeaders, createHttpTestServer, type HttpTestServer } from "./setup.ts";

let srv: HttpTestServer;
let boss: PgBoss;
let app: ReturnType<typeof createApp>;
const originalProvider = testEnv.LLM_PROVIDER;

beforeAll(async () => {
  testEnv.LLM_PROVIDER = "mock";
  resetMockProvider();
  srv = await createHttpTestServer("conversation-final-run-copy");
  boss = await createBoss({ connectionString: srv.testDb.url });
  app = createApp({ db: srv.db, registry: buildDefaultRegistry(srv.db), boss });
}, 120_000);

afterAll(async () => {
  if (originalProvider === undefined) delete testEnv.LLM_PROVIDER;
  else testEnv.LLM_PROVIDER = originalProvider;
  await disposeBoss(boss);
  await srv?.cleanup();
}, 60_000);

const TRANSFORM = [{ id: "result", kind: "transform", expression: "return { ok: true };" }];
const SEND_URL = "https://api.lieferdienst-berlin.de/v1/send";
const SEND = [{ id: "send", kind: "request", method: "POST", url: SEND_URL, body: {} }];
const SAVE_CARD = {
  question: FINAL_RUN_CARD_COPY.de.question,
  kind: "save_workflow_draft",
  summary: FINAL_RUN_CARD_COPY.de.summary,
  commit_intent: { kind: "save_workflow_draft", payload: {} },
};

async function conversationWithDraft(slug: string, steps: Array<Record<string, unknown>>) {
  const [conversation] = await srv.db
    .insert(conversations)
    .values({ tenant_id: srv.tenantId, owner_id: srv.userId, status: "active" })
    .returning({ id: conversations.id });
  if (!conversation) throw new Error("conversation fixture missing");
  await appendSnapshot(
    srv.tenantId,
    conversation.id,
    withLatestPreview(
      withWorkflowInspection({
        ...createEmptyDraftDocument("workflow_authoring"),
        workflow: { name: slug, slug, steps },
      }),
      { ok: true, summary: "dry run passed", input: {} },
    ),
    srv.db,
  );
  return conversation.id;
}

async function say(conversation_id: string, message: string, headers: Record<string, string>) {
  const response = await app.request(`/v1/conversations/${conversation_id}/messages`, {
    method: "POST",
    headers: { ...headers, "accept-language": "de-DE" },
    body: JSON.stringify({ message }),
  });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

async function finalCards(conversation_id: string) {
  const rows = await srv.db
    .select()
    .from(conversationElicitations)
    .where(eq(conversationElicitations.conversation_id, conversation_id))
    .orderBy(asc(conversationElicitations.created_at));
  return rows.filter(
    (row) =>
      (row.input as { commit_intent?: { kind?: string } } | null)?.commit_intent?.kind ===
      "save_workflow_draft",
  );
}

async function cardText(conversation_id: string): Promise<string | undefined> {
  const card = (await finalCards(conversation_id)).at(-1);
  if (!card?.parent_message_id) throw new Error("no final card with a message");
  const [message] = await srv.db
    .select({ content: conversationMessages.content })
    .from(conversationMessages)
    .where(eq(conversationMessages.id, card.parent_message_id));
  return (message?.content as { text?: string } | undefined)?.text;
}

async function expiredCard(conversation_id: string) {
  const [card] = await srv.db
    .insert(conversationElicitations)
    .values({
      tenant_id: srv.tenantId,
      conversation_id,
      tool_name: "ask_user_confirm",
      summary: SAVE_CARD.summary,
      input: SAVE_CARD,
      status: "pending",
      expires_at: sql`now() - interval '1 minute'`,
    })
    .returning({ id: conversationElicitations.id });
  if (!card) throw new Error("card fixture missing");
  await srv.db
    .update(conversations)
    .set({ status: "awaiting_input" })
    .where(eq(conversations.id, conversation_id));
  return card.id;
}

async function trialRun(conversation_id: string, headers: Record<string, string>) {
  getMockProvider().setConversePlan(conversation_id, [
    { tool: "dry_run_workflow", args: { input: {} } },
    { text: "Der Probe-Run ist fertig." },
  ]);
  const reply = await say(conversation_id, "Probier ihn aus.", headers);
  expect(reply.status, JSON.stringify(reply.body)).toBe(200);
  const open = (await finalCards(conversation_id)).filter((card) => card.status === "pending");
  expect(open).toHaveLength(1);
  const [card] = open;
  if (!card) throw new Error("the trial run opened no final card");
  return card.id;
}

async function savedWorkflow(slug: string) {
  const [row] = await srv.db
    .select()
    .from(workflows)
    .where(and(eq(workflows.tenant_id, srv.tenantId), eq(workflows.slug, slug)));
  return row;
}

test("a card opened again without a trial run in this turn does not claim one", async () => {
  const headers = await browserSessionHeaders(srv, srv.userId);
  const conversation_id = await conversationWithDraft("copy-no-probe", TRANSFORM);
  const first = await trialRun(conversation_id, headers);
  getMockProvider().setConversePlan(conversation_id, [{ text: "Okay." }]);
  const declined = await app.request(
    `/v1/conversations/${conversation_id}/elicitations/${first}/respond`,
    { method: "POST", headers, body: JSON.stringify({ output: { confirmed: false } }) },
  );
  expect(declined.status).toBeLessThan(300);
  await cancelConversationTurns(srv.db, srv.tenantId, conversation_id);
  getMockProvider().setConversePlan(conversation_id, [
    { text: "Die Karte unten f\u00fchrt ihn aus." },
  ]);

  const reply = await say(conversation_id, "F\u00fchre ihn jetzt aus.", headers);

  expect(reply.status, JSON.stringify(reply.body)).toBe(200);
  const open = (await finalCards(conversation_id)).filter((card) => card.status === "pending");
  expect(open.map((card) => card.id)).not.toContain(first);
  expect(open).toHaveLength(1);
  expect(await cardText(conversation_id)).toBe(FINAL_RUN_CARD_COPY.de.ready);
});

test("a card after a trial run in this turn names the trial run and both ways to confirm", async () => {
  const headers = await browserSessionHeaders(srv, srv.userId);
  const conversation_id = await conversationWithDraft("copy-probe", TRANSFORM);

  await trialRun(conversation_id, headers);

  const text = await cardText(conversation_id);
  expect(text).toBe(FINAL_RUN_CARD_COPY.de.probed);
  expect(text).toContain("\u201eja\u201c");
});

test("a card a workspace rule confirmed says so instead of asking for a click", async () => {
  const headers = await browserSessionHeaders(srv, srv.userId);
  const slug = "copy-rule";
  await srv.db.delete(externalApprovalPolicies);
  await srv.db.insert(externalApprovalPolicies).values({
    tenant_id: srv.tenantId,
    revision: 5,
    rules: [{ area: "http", connector_id: null, operation: `POST ${SEND_URL}`, mode: "allow" }],
    adopted: [],
  });
  try {
    const conversation_id = await conversationWithDraft(slug, SEND);
    getMockProvider().setConversePlan(conversation_id, [
      { tool: "save_workflow_draft", args: {} },
      { text: "Gespeichert." },
    ]);

    const reply = await say(conversation_id, "Mach den Versand-Workflow fertig.", headers);

    expect(reply.status, JSON.stringify(reply.body)).toBe(200);
    expect((await savedWorkflow(slug))?.lifecycle).toBe("active");
    const text = await cardText(conversation_id);
    expect(text).toBe(FINAL_RUN_CARD_COPY.de.rule.replace("{rule}", `POST ${SEND_URL}`));
    expect(text).not.toContain("Klick auf der Karte");
  } finally {
    await srv.db.delete(externalApprovalPolicies);
  }
});

test("the server refuses a click on a card whose deadline passed before the sweeper ran", async () => {
  const headers = await browserSessionHeaders(srv, srv.userId);
  const conversation_id = await conversationWithDraft("copy-expired-click", TRANSFORM);
  const elicitation_id = await expiredCard(conversation_id);

  const response = await app.request(`/v1/conversations/${conversation_id}/workflow-reviews`, {
    method: "POST",
    headers,
    body: JSON.stringify({ elicitation_id }),
  });

  const body = (await response.json()) as { code?: string };
  expect(response.status, JSON.stringify(body)).toBe(410);
  expect(body.code).toBe("card_expired");
  expect(await savedWorkflow("copy-expired-click")).toBeUndefined();
});

test("a typed ja does not confirm a card whose deadline passed", async () => {
  const headers = await browserSessionHeaders(srv, srv.userId);
  const slug = "copy-expired-typed";
  const conversation_id = await conversationWithDraft(slug, TRANSFORM);
  const elicitation_id = await expiredCard(conversation_id);
  getMockProvider().setConversePlan(conversation_id, [{ text: "Die Karte ist abgelaufen." }]);

  const reply = await say(conversation_id, "ja", headers);

  expect(reply.status, JSON.stringify(reply.body)).toBe(200);
  expect(await savedWorkflow(slug)).toBeUndefined();
  const [card] = await srv.db
    .select({ status: conversationElicitations.status })
    .from(conversationElicitations)
    .where(eq(conversationElicitations.id, elicitation_id));
  expect(card?.status).toBe("timeout");
});

test("asking again right after the deadline opens a fresh card without waiting for the sweeper", async () => {
  const headers = await browserSessionHeaders(srv, srv.userId);
  const conversation_id = await conversationWithDraft("copy-expired-again", TRANSFORM);
  const lapsed = await trialRun(conversation_id, headers);
  await srv.db
    .update(conversationElicitations)
    .set({ expires_at: sql`now() - interval '1 minute'` })
    .where(eq(conversationElicitations.id, lapsed));
  getMockProvider().setConversePlan(conversation_id, [{ text: "Ich frage dich erneut." }]);

  const reply = await say(
    conversation_id,
    "Frag mich erneut: \u201eSpeichern, im Echtbetrieb einschalten, einmal ausf\u00fchren?\u201c",
    headers,
  );

  expect(reply.status, JSON.stringify(reply.body)).toBe(200);
  const cards = await finalCards(conversation_id);
  expect(cards.find((card) => card.id === lapsed)?.status).toBe("timeout");
  const open = cards.filter((card) => card.status === "pending");
  expect(open).toHaveLength(1);
  expect(open[0]?.id).not.toBe(lapsed);
});

test("the card list shows a card as expired once its deadline passed", async () => {
  const headers = await browserSessionHeaders(srv, srv.userId);
  const conversation_id = await conversationWithDraft("copy-expired-list", TRANSFORM);
  const elicitation_id = await expiredCard(conversation_id);

  const response = await app.request(`/v1/conversations/${conversation_id}/cards`, { headers });

  const body = (await response.json()) as {
    cards: Array<{ elicitation_id: string | null; state: string; reason: string | null }>;
  };
  expect(response.status, JSON.stringify(body)).toBe(200);
  const card = body.cards.find((item) => item.elicitation_id === elicitation_id);
  expect(card).toMatchObject({ state: "expired", reason: "deadline_passed" });
});
