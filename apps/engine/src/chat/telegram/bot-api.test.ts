import { expect, test } from "bun:test";
import { createDeterministicUuidFactory } from "../../test-helpers/determinism/ids.ts";
import { telegramApprovalAction } from "./approval.ts";
import { TelegramBotApi } from "./bot-api.ts";

const nextId = createDeterministicUuidFactory(2);

test("approval buttons fit Telegram's callback limit and retain both identifiers", async () => {
  const buttons: { callback_data: string }[] = [];
  const api = new TelegramBotApi("123:fixture", async (_url, init) => {
    buttons.push(...JSON.parse(String(init?.body)).reply_markup.inline_keyboard[0]);
    return Response.json({ ok: true, result: { message_id: 9 } });
  });
  const card = {
    tenant_id: nextId(),
    workspace_id: "bot:123",
    channel_id: "456",
    approval_id: nextId(),
    conversation_id: nextId(),
    summary: "Run once?",
  };
  expect(await api.send("456", card.summary, card)).toEqual({ message_id: 9 });
  expect(buttons).toHaveLength(2);
  for (const [index, verb] of ["approve", "reject"].entries()) {
    const data = buttons[index]!.callback_data;
    expect(Buffer.byteLength(data)).toBeLessThanOrEqual(64);
    expect(telegramApprovalAction(data)).toEqual({
      action_id: verb + ":" + card.approval_id,
      value: card.conversation_id,
    });
  }
  expect(telegramApprovalAction("unrecognized")).toBeNull();
  expect(() => api.send("-456", "group")).toThrow("private");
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
