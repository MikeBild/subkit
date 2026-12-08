import { SlackAdapter } from "@chat-adapter/slack";
import { TelegramAdapter } from "@chat-adapter/telegram";
import { createMockChatInstance, threadIdContract } from "@chat-adapter/tests";
import type { Adapter, ChatInstance, Message } from "chat";
import { afterAll, describe, expect, it, vi } from "vitest";
import { computeSlackSignature } from "../../../../test-helpers/chat/slack-signature.ts";

const SECRET = "contract-signing-secret";
const TELEGRAM_SECRET = "contract-telegram-secret";

const slack = () =>
  new SlackAdapter({ signingSecret: SECRET, botToken: "xoxb-contract", botUserId: "U_BOT" });
const telegram = () =>
  new TelegramAdapter({
    botToken: "777:contract",
    secretToken: TELEGRAM_SECRET,
    mode: "webhook",
    userName: "subkit_bot",
    persistThreadHistory: false,
  });

threadIdContract({
  name: "slack",
  encode: (decoded: { channel: string; threadTs: string }) => slack().encodeThreadId(decoded),
  decode: (id) => slack().decodeThreadId(id),
  cases: [
    { decoded: { channel: "C123", threadTs: "1795400000.000100" } },
    { decoded: { channel: "D123", threadTs: "" } },
  ],
  isDM: {
    fn: (id) => slack().isDM(id),
    dmThreadId: slack().encodeThreadId({ channel: "D123", threadTs: "" }),
    nonDmThreadId: slack().encodeThreadId({ channel: "C123", threadTs: "1.0" }),
  },
});

threadIdContract({
  name: "telegram",
  encode: (decoded: { chatId: string }) => telegram().encodeThreadId(decoded),
  decode: (id) => {
    const { chatId } = telegram().decodeThreadId(id);
    return { chatId };
  },
  cases: [{ decoded: { chatId: "4242" } }],
});

function slackEvent(user: string, extra: Record<string, unknown> = {}): Request {
  const body = JSON.stringify({
    type: "event_callback",
    team_id: "T_CONTRACT",
    event_id: `Ev-${user}`,
    event: {
      type: "message",
      channel: "D123",
      channel_type: "im",
      user,
      text: "hello",
      ts: "1795400000.000100",
      ...extra,
    },
  });
  const timestamp = String(Math.floor(Date.now() / 1000));
  return new Request("https://engine.test/v1/chat/slack/events", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-slack-request-timestamp": timestamp,
      "x-slack-signature": computeSlackSignature(SECRET, timestamp, body),
    },
    body,
  });
}

async function slackSetup() {
  const adapter = slack();
  const chat = createMockChatInstance();
  await adapter.initialize(chat);
  return { adapter, chat };
}

const slackSelf = () =>
  slackEvent("U_BOT", {
    bot_id: "B_BOT",
    subtype: "bot_message",
    bot_profile: { user_id: "U_BOT" },
  });

function telegramUpdate(from: { id: number; is_bot: boolean }): Request {
  return new Request("https://engine.test/v1/chat/telegram/events", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-telegram-bot-api-secret-token": TELEGRAM_SECRET,
    },
    body: JSON.stringify({
      update_id: from.id,
      message: {
        message_id: 1,
        date: 0,
        chat: { id: 4242, type: "private" },
        from: {
          ...from,
          first_name: "Contract",
          ...(from.is_bot ? { username: "subkit_bot" } : {}),
        },
        text: "hello",
      },
    }),
  });
}

afterAll(() => {
  vi.unstubAllGlobals();
});

async function telegramSetup() {
  {
    vi.stubGlobal("fetch", async () =>
      Response.json({
        ok: true,
        result: { id: 777, is_bot: true, first_name: "SubKit", username: "subkit_bot" },
      }),
    );
    const adapter = telegram();
    const chat = createMockChatInstance();
    await adapter.initialize(chat);
    return { adapter, chat };
  }
}

async function dispatched(
  setup: () => Promise<{ adapter: Adapter; chat: ChatInstance }>,
  request: Request,
): Promise<Message> {
  const { adapter, chat } = await setup();
  const response = await adapter.handleWebhook(request);
  expect(response.status).toBe(200);
  expect(chat).toHaveDispatched("processMessage");
  const call = vi.mocked(chat.processMessage).mock.calls[0];
  const message = call?.[2];
  const resolved = typeof message === "function" ? await message() : message;
  if (!resolved) throw new Error("no message was dispatched");
  return resolved;
}

describe("self messages reach the gateway marked as the bot's own", () => {
  it("Slack marks a person's message as foreign and the bot's message as its own", async () => {
    expect((await dispatched(slackSetup, slackEvent("U_PERSON"))).author.isMe).toBe(false);
    expect((await dispatched(slackSetup, slackSelf())).author.isMe).toBe(true);
  });

  it("Telegram marks a person's message as foreign and the bot's message as its own", async () => {
    expect(
      (await dispatched(telegramSetup, telegramUpdate({ id: 4242, is_bot: false }))).author.isMe,
    ).toBe(false);
    expect(
      (await dispatched(telegramSetup, telegramUpdate({ id: 777, is_bot: true }))).author.isMe,
    ).toBe(true);
  });
});

function telegramCommand(text: string, length: number): Request {
  return new Request("https://engine.test/v1/chat/telegram/events", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-telegram-bot-api-secret-token": TELEGRAM_SECRET,
    },
    body: JSON.stringify({
      update_id: 9,
      message: {
        message_id: 7,
        date: 0,
        chat: { id: 4242, type: "private" },
        from: { id: 4242, is_bot: false, first_name: "Contract" },
        text,
        entities: [{ type: "bot_command", offset: 0, length }],
      },
    }),
  });
}

describe("channel features the gateway relies on", () => {
  it("Telegram commands arrive as slash commands that keep the message id for dedup", async () => {
    const { adapter, chat } = await telegramSetup();
    await adapter.handleWebhook(telegramCommand("/run weekly region=eu", 4));
    expect(chat).toHaveDispatched("processSlashCommand");
    const event = vi.mocked(chat.processSlashCommand).mock.calls[0]?.[0];
    expect(event?.command).toBe("/run");
    expect(event?.text).toBe("weekly region=eu");
    expect(event?.raw).toMatchObject({ message_id: 7 });
  });

  it("Slack files keep the metadata to download them again after the queue", async () => {
    const message = await dispatched(
      slackSetup,
      slackEvent("U_PERSON", {
        subtype: "file_share",
        files: [
          {
            id: "F1",
            name: "numbers.csv",
            mimetype: "text/csv",
            size: 8,
            url_private: "https://files.slack.com/files-pri/T_CONTRACT-F1/numbers.csv",
          },
        ],
      }),
    );
    expect(message.attachments[0]).toMatchObject({
      name: "numbers.csv",
      mimeType: "text/csv",
      size: 8,
      fetchMetadata: { url: "https://files.slack.com/files-pri/T_CONTRACT-F1/numbers.csv" },
    });
  });
});
