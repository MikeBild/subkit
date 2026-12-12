import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { serve } from "@hono/node-server";
import { FINAL_RUN_CARD_COPY } from "@shared/i18n/final-run-pick.ts";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { setConfigKey } from "../../config/loader.ts";
import { requestFinalRunLink } from "../../conversations/final-run-link.ts";
import { insertFinalRunCard } from "../../conversations/persistence/final-run-store.ts";
import { currentCard } from "../../conversations/public/elicitation.ts";
import {
  type ConversationTestCtx,
  createConversationTestCtx,
} from "../../conversations/tests/setup.ts";
import {
  chatIdentities,
  chatWorkspaces,
  conversationElicitations,
  toolApprovals,
} from "../../db/schema/index.ts";
import { getMockProvider } from "../../llm/mock-provider.ts";
import type { ChatSdkGateway } from "../adapters/chat-sdk/gateway.ts";
import { createSlackGateway } from "../adapters/chat-sdk/slack.ts";
import { createTelegramGateway, type TelegramGateway } from "../adapters/chat-sdk/telegram.ts";
import { handleChatEvent } from "../dispatcher.ts";
import { cardRef } from "../persistence/card-messages.ts";
import { resolveChatPrincipal } from "../principal.ts";
import type { ChatEvent } from "../types.ts";

const SECRET = "final-run-signing-secret";
const TEAM = "T_FINAL";
const CHANNEL = "C_FINAL";
const SLACK_USER = "U_FINAL";
const BOT = "778";
const TG_CHAT = "4343";
const ENGINE = "http://engine.final-run.test";

interface ApiCall {
  readonly method: string;
  readonly body: string;
}

let ctx: ConversationTestCtx;
let slack: ChatSdkGateway;
let telegram: TelegramGateway;
const slackCalls: ApiCall[] = [];
const telegramCalls: ApiCall[] = [];
const servers: Array<ReturnType<typeof serve>> = [];
let ts = 1_795_428_000;

function listen(app: Hono): Promise<string> {
  return new Promise((resolve) => {
    const server = serve(
      { fetch: app.fetch, port: 0, hostname: "127.0.0.1", overrideGlobalObjects: false },
      (info) => resolve(`http://127.0.0.1:${info.port}`),
    );
    servers.push(server);
  });
}

function slackApi(): Hono {
  const app = new Hono();
  app.post("/api/:method", async (c) => {
    const method = c.req.param("method");
    slackCalls.push({ method, body: decodeURIComponent(await c.req.text()) });
    if (method === "auth.test") return c.json({ ok: true, user_id: "U_BOT", bot_id: "B_BOT" });
    ts += 1;
    return c.json({
      ok: true,
      channel: CHANNEL,
      ts: `${ts}.000100`,
      message: { ts: `${ts}.000100` },
    });
  });
  return app;
}

function telegramApi(): Hono {
  const app = new Hono();
  let id = 10;
  app.post("/:bot/:method", async (c) => {
    const method = c.req.param("method");
    telegramCalls.push({ method, body: await c.req.text() });
    if (method === "getMe")
      return c.json({
        ok: true,
        result: { id: Number(BOT), is_bot: true, first_name: "SubKit", username: "subkit_bot" },
      });
    id += 1;
    return c.json({
      ok: true,
      result: { message_id: id, date: 0, chat: { id: Number(TG_CHAT), type: "private" }, text: "" },
    });
  });
  return app;
}

function mention(thread: string, text: string): ChatEvent {
  return {
    platform: "slack",
    workspace_id: TEAM,
    channel_id: CHANNEL,
    thread_id: thread,
    user_id: SLACK_USER,
    kind: "mention",
    text,
    raw: {},
  };
}

async function linkedFinalCard(thread: string) {
  const first = await handleChatEvent(
    { db: ctx.testDb.db, adapter: slack },
    mention(thread, "hello"),
  );
  const conversation_id = first.conversation_id;
  if (!conversation_id) throw new Error("no conversation");
  const principal = await resolveChatPrincipal(ctx.testDb.db, ctx.tenant_id, ctx.user_id);
  const link = await requestFinalRunLink(ctx.testDb.db, {
    principal,
    surface: "chat",
    conversation_id,
    draft_digest: `digest-${thread}`,
  });
  if (!link) throw new Error("no link");
  const copy = FINAL_RUN_CARD_COPY.en;
  await insertFinalRunCard(ctx.testDb.db, {
    id: link.elicitation_id,
    tenant_id: ctx.tenant_id,
    conversation_id,
    text: copy.linkText,
    summary: copy.summary,
    input: {
      question: copy.question,
      kind: "save_workflow_draft",
      summary: copy.summary,
      commit_intent: { kind: "save_workflow_draft", payload: {}, description: copy.summary },
      draft_digest: `digest-${thread}`,
      ...link.fields,
    },
  });
  const card = await currentCard(ctx.testDb.db, {
    tenant_id: ctx.tenant_id,
    conversation_id,
    card_id: link.elicitation_id,
  });
  if (!card) throw new Error("card missing");
  const url = link.fields.approval_url as string;
  const approval_id = (link.fields.final_run_link as { approval_id: string }).approval_id;
  return { card, conversation_id, url, approval_id };
}

async function untouched(card_id: string, approval_id: string) {
  const [row] = await ctx.testDb.db
    .select()
    .from(conversationElicitations)
    .where(eq(conversationElicitations.id, card_id));
  const [approval] = await ctx.testDb.db
    .select()
    .from(toolApprovals)
    .where(eq(toolApprovals.id, approval_id));
  expect(row?.status).toBe("pending");
  expect(row?.output).toBeNull();
  expect(approval?.granted_at).toBeNull();
  expect(approval?.consumed_at).toBeNull();
}

beforeAll(async () => {
  ctx = await createConversationTestCtx("final-run-link-channel");
  await setConfigKey("server.public_base_url", ENGINE, { force: true });
  const db = ctx.testDb.db;
  const [slackRow] = await db
    .insert(chatWorkspaces)
    .values({
      tenant_id: ctx.tenant_id,
      platform: "slack",
      workspace_id: TEAM,
      bot_ciphertext: Buffer.alloc(8, 1),
      bot_iv: Buffer.alloc(8, 2),
      bot_auth_tag: Buffer.alloc(8, 3),
    })
    .returning();
  const [tgRow] = await db
    .insert(chatWorkspaces)
    .values({
      tenant_id: ctx.tenant_id,
      platform: "telegram",
      workspace_id: `${BOT}:${TG_CHAT}`,
      bot_ciphertext: Buffer.alloc(8, 1),
      bot_iv: Buffer.alloc(8, 2),
      bot_auth_tag: Buffer.alloc(8, 3),
    })
    .returning();
  if (!slackRow || !tgRow) throw new Error("workspace seed failed");
  await db.insert(chatIdentities).values({
    tenant_id: ctx.tenant_id,
    user_id: ctx.user_id,
    platform: "slack",
    workspace_id: TEAM,
    platform_user_id: SLACK_USER,
  });
  const slackUrl = await listen(slackApi());
  const telegramUrl = await listen(telegramApi());
  slack = createSlackGateway({
    db,
    binding: { tenant_id: ctx.tenant_id, workspace_row_id: slackRow.id, locale: "en" },
    signingSecret: SECRET,
    botToken: "xoxb-final",
    workspace_id: TEAM,
    apiUrl: `${slackUrl}/api/`,
    retries: 0,
  });
  telegram = createTelegramGateway({
    db,
    binding: { tenant_id: ctx.tenant_id, workspace_row_id: tgRow.id, locale: "en" },
    bot_id: BOT,
    token: `${BOT}:finaltoken`,
    vault_item_id: null,
    apiUrl: telegramUrl,
  });
});

afterAll(async () => {
  for (const server of servers) await new Promise<void>((resolve) => server.close(() => resolve()));
  await ctx?.cleanup();
});

describe("a final card in a channel is answered through its link", () => {
  test("Slack and Telegram show the link to the card, not approve buttons", async () => {
    const { card, url } = await linkedFinalCard("1795500000.000100");
    expect(url.startsWith(`${ENGINE}/v1/tool-approvals/decide?grant=`)).toBe(true);
    await slack.postCard(
      { tenant_id: ctx.tenant_id, workspace_id: TEAM, channel_id: CHANNEL },
      card,
    );
    const posted = slackCalls.filter((call) => call.method === "chat.postMessage").at(-1);
    expect(posted?.body).toContain(url);
    expect(posted?.body).not.toContain('"action_id":"approve"');
    await telegram.postCard(
      { tenant_id: ctx.tenant_id, workspace_id: `${BOT}:${TG_CHAT}`, channel_id: TG_CHAT },
      card,
    );
    const sent = telegramCalls.filter((call) => call.method === "sendMessage").at(-1)?.body ?? "";
    expect(sent).toContain(url);
    expect(sent).not.toContain("Approve");
  }, 60_000);

  test("a typed yes (ja) in the channel does nothing to the final card", async () => {
    const thread = "1795500001.000100";
    const { card, conversation_id, approval_id } = await linkedFinalCard(thread);
    getMockProvider().setConversePlan(conversation_id, [{ text: "Open the link to confirm." }]);
    await handleChatEvent({ db: ctx.testDb.db, adapter: slack }, mention(thread, "ja")).catch(
      () => null,
    );
    await untouched(card.id, approval_id);
  }, 60_000);

  test("an approve click on the final card is refused and writes nothing", async () => {
    const { card, approval_id } = await linkedFinalCard("1795500002.000100");
    const click: ChatEvent = {
      platform: "slack",
      workspace_id: TEAM,
      channel_id: CHANNEL,
      thread_id: "1795500002.000100",
      user_id: SLACK_USER,
      kind: "interaction",
      text: "",
      interaction: { action_id: "approve", value: cardRef(card.id) },
      raw: {},
    };
    await handleChatEvent({ db: ctx.testDb.db, adapter: slack }, click).catch(() => null);
    await untouched(card.id, approval_id);
  }, 60_000);
});
