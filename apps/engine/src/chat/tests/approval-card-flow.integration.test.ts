import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import {
  currentCard,
  onCardSettled,
  startCardAct,
} from "../../conversations/public/elicitation.ts";
import {
  type ConversationTestCtx,
  createConversationTestCtx,
} from "../../conversations/tests/setup.ts";
import { chatIdentities, chatWorkspaces } from "../../db/schema/index.ts";
import { getMockProvider } from "../../llm/mock-provider.ts";
import { slackHeaders } from "../../test-helpers/chat/slack-signature.ts";
import type { ChatSdkGateway } from "../adapters/chat-sdk/gateway.ts";
import { createSlackGateway } from "../adapters/chat-sdk/slack.ts";
import { createTelegramGateway, type TelegramGateway } from "../adapters/chat-sdk/telegram.ts";
import { syncCardMessages } from "../card-sync.ts";
import { handleChatEvent } from "../dispatcher.ts";
import { cardRef, rememberCardMessage } from "../persistence/card-messages.ts";
import { ChatAdapterRegistry } from "../registry.ts";
import type { ChatEvent } from "../types.ts";

const SECRET = "flow-signing-secret";
const TEAM = "T_FLOW";
const CHANNEL = "C_FLOW";
const SLACK_USER = "U_FLOW";
const BOT = "777";
const TG_CHAT = "4242";

interface ApiCall {
  readonly method: string;
  readonly body: string;
}

let ctx: ConversationTestCtx;
let slack: ChatSdkGateway;
let telegram: TelegramGateway;
let telegramRow = "";
const slackCalls: ApiCall[] = [];
const telegramCalls: ApiCall[] = [];
const servers: Array<ReturnType<typeof serve>> = [];
let stopSync: () => void = () => {};
let ts = 1_795_427_000;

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
    if (method === "answerCallbackQuery") return c.json({ ok: true, result: true });
    id += 1;
    return c.json({
      ok: true,
      result: { message_id: id, date: 0, chat: { id: Number(TG_CHAT), type: "private" }, text: "" },
    });
  });
  return app;
}

async function slackClick(
  actionId: string,
  value: string,
  messageTs: string,
): Promise<ChatEvent[]> {
  const payload = {
    type: "block_actions",
    team: { id: TEAM },
    user: { id: SLACK_USER, team_id: TEAM },
    channel: { id: CHANNEL },
    trigger_id: `trigger-${actionId}-${value}`,
    container: { type: "message", message_ts: messageTs, channel_id: CHANNEL },
    message: { ts: messageTs, blocks: [] },
    actions: [{ type: "button", action_id: actionId, value, action_ts: `${ts}.1` }],
  };
  const body = new URLSearchParams({ payload: JSON.stringify(payload) }).toString();
  const events: ChatEvent[] = [];
  const response = await slack.ingest(
    new Request("https://engine.test/v1/chat/slack/interactions", {
      method: "POST",
      headers: slackHeaders(SECRET, body, "application/x-www-form-urlencoded"),
      body,
    }),
    { enqueue: async (event) => void events.push(event) },
  );
  expect(response.status).toBe(200);
  return events;
}

async function openConfirmCard(thread: string) {
  const mention = (text: string): ChatEvent => ({
    platform: "slack",
    workspace_id: TEAM,
    channel_id: CHANNEL,
    thread_id: thread,
    user_id: SLACK_USER,
    kind: "mention",
    text,
    raw: {},
  });
  const first = await handleChatEvent({ db: ctx.testDb.db, adapter: slack }, mention("hello"));
  if (!first.conversation_id) throw new Error("no conversation");
  getMockProvider().setConversePlan(first.conversation_id, [
    { tool: "ask_user_confirm", args: { question: "Send the weekly report?", kind: "generic" } },
    { tool: "save_workflow_draft", args: {} },
  ]);
  const before = slackCalls.length;
  const second = await handleChatEvent({ db: ctx.testDb.db, adapter: slack }, mention("continue"));
  expect(second.approval_sent).toBe(true);
  const posted = slackCalls
    .slice(before)
    .filter((call) => call.method === "chat.postMessage")
    .at(-1);
  if (!posted) throw new Error("the card was not posted to Slack");
  expect(posted.body).toContain('"action_id":"approve"');
  const messageTs = `${ts}.000100`;
  const conversation_id = first.conversation_id;
  const pending = second.loop?.pending_elicitation_id;
  if (!pending) throw new Error("no pending card");
  const card = await currentCard(ctx.testDb.db, {
    tenant_id: ctx.tenant_id,
    conversation_id,
    card_id: pending,
  });
  if (!card) throw new Error("card missing");
  return { card, conversation_id, messageTs };
}

beforeAll(async () => {
  ctx = await createConversationTestCtx("card-flow");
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
  telegramRow = tgRow.id;
  await db.insert(chatIdentities).values([
    {
      tenant_id: ctx.tenant_id,
      user_id: ctx.user_id,
      platform: "slack",
      workspace_id: TEAM,
      platform_user_id: SLACK_USER,
    },
    {
      tenant_id: ctx.tenant_id,
      user_id: ctx.user_id,
      platform: "telegram",
      workspace_id: `${BOT}:${TG_CHAT}`,
      platform_user_id: TG_CHAT,
    },
  ]);
  const slackUrl = await listen(slackApi());
  const telegramUrl = await listen(telegramApi());
  slack = createSlackGateway({
    db,
    binding: { tenant_id: ctx.tenant_id, workspace_row_id: slackRow.id, locale: "en" },
    signingSecret: SECRET,
    botToken: "xoxb-flow",
    workspace_id: TEAM,
    apiUrl: `${slackUrl}/api/`,
    retries: 0,
  });
  telegram = createTelegramGateway({
    db,
    binding: { tenant_id: ctx.tenant_id, workspace_row_id: tgRow.id, locale: "en" },
    bot_id: BOT,
    token: `${BOT}:flowtoken`,
    vault_item_id: null,
    apiUrl: telegramUrl,
  });
  const registry = new ChatAdapterRegistry();
  registry.register({ tenant_id: ctx.tenant_id, platform: "slack", workspace_id: TEAM }, slack);
  registry.register(
    { tenant_id: ctx.tenant_id, platform: "telegram", workspace_id: `${BOT}:${TG_CHAT}` },
    telegram,
  );
  stopSync = onCardSettled(syncCardMessages(registry));
});

afterAll(async () => {
  stopSync();
  for (const server of servers) await new Promise<void>((resolve) => server.close(() => resolve()));
  await ctx?.cleanup();
});

describe("one approval gate behind every channel", () => {
  test("an approval in Slack resolves the same card everywhere", async () => {
    const { card, conversation_id, messageTs } = await openConfirmCard("1795400000.000100");
    const ref = cardRef(card.id);
    const mirrored = await telegram.postCard(
      { tenant_id: ctx.tenant_id, workspace_id: `${BOT}:${TG_CHAT}`, channel_id: TG_CHAT },
      card,
    );
    await rememberCardMessage(ctx.testDb.db, {
      tenant_id: ctx.tenant_id,
      card_id: card.id,
      workspace_row_id: telegramRow,
      thread_id: mirrored.thread_id ?? "",
      message_id: mirrored.platform_message_id,
    });
    const keyboard =
      telegramCalls.filter((call) => call.method === "sendMessage").at(-1)?.body ?? "";
    const approveData: string = JSON.parse(keyboard)
      .reply_markup.inline_keyboard.flat()
      .find((key: { text: string }) => key.text === "Approve")?.callback_data;
    expect(Buffer.byteLength(approveData)).toBeLessThanOrEqual(64);

    const [click] = await slackClick("approve", ref, messageTs);
    if (!click) throw new Error("the click was not enqueued");
    expect(click.interaction).toEqual({ action_id: "approve", value: ref });
    const outcome = await handleChatEvent({ db: ctx.testDb.db, adapter: slack }, click);
    expect(outcome.status).toBe("approved");

    const settled = await currentCard(ctx.testDb.db, {
      tenant_id: ctx.tenant_id,
      conversation_id,
      card_id: card.id,
    });
    expect(settled?.state).toBe("fulfilled");
    expect(settled?.answer).toEqual({ confirmed: true });

    const slackUpdate = slackCalls.filter((call) => call.method === "chat.update").at(-1);
    expect(slackUpdate?.body).toContain(messageTs);
    expect(slackUpdate?.body).not.toContain('"action_id":"approve"');
    const telegramEdit = telegramCalls
      .filter((call) => call.method.startsWith("editMessage"))
      .at(-1);
    expect(telegramEdit).toBeDefined();
    expect(telegramEdit?.body).not.toContain(approveData);

    const events: ChatEvent[] = [];
    await telegram.ingestUpdate(
      {
        update_id: 9001,
        callback_query: {
          id: "cb-1",
          from: { id: Number(TG_CHAT), is_bot: false, first_name: "Flow" },
          message: {
            message_id: 11,
            date: 0,
            chat: { id: Number(TG_CHAT), type: "private" },
            text: "x",
          },
          data: approveData,
        },
      },
      async (event) => void events.push(event),
    );
    const [late] = events;
    if (!late) throw new Error("the Telegram click was not enqueued");
    expect(late.interaction?.action_id).toBe("approve");
    const replay = await handleChatEvent({ db: ctx.testDb.db, adapter: telegram }, late);
    expect(replay.status).toBe("ignored");
    const still = await currentCard(ctx.testDb.db, {
      tenant_id: ctx.tenant_id,
      conversation_id,
      card_id: card.id,
    });
    expect(still?.resolved_at).toBe(settled?.resolved_at ?? null);
  }, 60_000);

  test("an approval in the Cockpit turns the Slack card into its resolved form", async () => {
    const { card, conversation_id, messageTs } = await openConfirmCard("1795400001.000100");
    const updatesBefore = slackCalls.filter((call) => call.method === "chat.update").length;
    const start = await startCardAct(ctx.testDb.db, {
      ref: { tenant_id: ctx.tenant_id, conversation_id, card_id: card.id },
      principal: {
        provider: "test",
        kind: "user",
        id: ctx.user_id,
        tenant_id: ctx.tenant_id,
        roles: ["admin"],
      },
      request: { action: "answer", output: { confirmed: false } },
      surface: "http",
    });
    if (start.kind !== "ready") throw new Error("the card was already settled");
    await start.run();
    const updates = slackCalls.filter((call) => call.method === "chat.update");
    expect(updates.length).toBe(updatesBefore + 1);
    expect(updates.at(-1)?.body).toContain(messageTs);
    expect(updates.at(-1)?.body).toContain("Decline");
    expect(updates.at(-1)?.body).not.toContain('"action_id":"deny"');
  }, 60_000);
});
