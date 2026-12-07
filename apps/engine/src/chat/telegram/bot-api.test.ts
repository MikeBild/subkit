import { expect, test } from "bun:test";
import { TelegramBotApi, telegramWebhookSecret } from "./bot-api.ts";

test("the webhook secret is derived from the token and never contains it", () => {
  const api = new TelegramBotApi("123:fixture");
  expect(api.webhookSecret).toBe(telegramWebhookSecret("123:fixture"));
  expect(api.webhookSecret).toMatch(/^[0-9a-f]{64}$/);
  expect(api.webhookSecret).not.toContain("fixture");
  expect(() => new TelegramBotApi("not-a-token")).toThrow("Invalid Telegram bot token");
});

test("polls only for messages and callbacks and keeps the bot credential out of errors", async () => {
  let payload: unknown;
  const api = new TelegramBotApi("123:privatefixture", async (url, init) => {
    payload = JSON.parse(String(init?.body));
    throw new Error(String(url));
  });
  const failure = await api
    .getUpdates(17, new AbortController().signal)
    .catch((error: Error) => error.message);
  expect(failure).toBe("Telegram getUpdates could not reach the Bot API");
  expect(payload).toEqual({
    offset: 17,
    timeout: 25,
    allowed_updates: ["message", "callback_query"],
  });
});
