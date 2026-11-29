import { timingSafeEqual } from "node:crypto";
import { readJsonBody } from "@shared/read-json-body.ts";
import { z } from "zod";
import type { ChatAdapter } from "../adapter.ts";
import type { ApprovalCard, ChatDelivery, ChatEvent, VerifiedEvent } from "../types.ts";
import { telegramApprovalAction } from "./approval.ts";
import type { TelegramBotApi } from "./bot-api.ts";

const sender = z.object({ id: z.number().int().positive(), is_bot: z.literal(false) });
const chat = z.object({ id: z.number().int().positive(), type: z.literal("private") });
const privateUpdate = z.object({
  update_id: z.number().int().nonnegative(),
  message: z.object({ chat, from: sender, text: z.string().min(1) }).optional(),
  callback_query: z
    .object({
      id: z.string(),
      from: sender,
      data: z.string(),
      message: z.object({ chat }),
    })
    .optional(),
});

export function telegramEvent(raw: unknown, botId: string): ChatEvent | null {
  const parsed = privateUpdate.safeParse(raw);
  if (!parsed.success) return null;
  const { message, callback_query: callback, update_id } = parsed.data;
  const chatId = callback?.message.chat.id ?? message?.chat.id;
  const senderId = callback?.from.id ?? message?.from.id;
  if (!chatId || chatId !== senderId || !!message === !!callback) return null;
  const interaction = callback ? telegramApprovalAction(callback.data) : undefined;
  if (callback && !interaction) return null;
  return {
    platform: "telegram",
    workspace_id: `${botId}:${chatId}`,
    channel_id: String(chatId),
    user_id: String(senderId),
    is_direct_message: true,
    event_key: String(update_id),
    ...(interaction
      ? { kind: "interaction", interaction }
      : { kind: "mention", text: message!.text }),
    raw: {},
  };
}

export class TelegramAdapter implements ChatAdapter {
  readonly platform = "telegram";
  constructor(
    readonly api: TelegramBotApi,
    readonly botId: string,
    readonly vaultItemId: string | null = null,
  ) {}

  async verify(req: Request): Promise<VerifiedEvent | null> {
    const header = Buffer.from(req.headers.get("X-Telegram-Bot-Api-Secret-Token") ?? "");
    const expected = Buffer.from(this.api.webhookSecret);
    if (header.length !== expected.length || !timingSafeEqual(header, expected)) return null;
    const raw: unknown = await readJsonBody(req);
    return telegramEvent(raw, this.botId) ? { platform: this.platform, raw } : null;
  }

  async receive(ev: VerifiedEvent): Promise<ChatEvent> {
    const event = telegramEvent(ev.raw, this.botId);
    if (!event) throw new Error("Invalid Telegram private chat update");
    return event;
  }

  async send(delivery: ChatDelivery) {
    if (delivery.card) return this.sendApproval(delivery.card);
    const result = await this.api.send(delivery.channel_id, delivery.text ?? "");
    return { platform_message_id: String(result.message_id) };
  }

  async update(delivery: ChatDelivery, messageId: string) {
    await this.api.edit(delivery.channel_id, messageId, delivery.text ?? "");
  }

  async sendApproval(card: ApprovalCard) {
    const text = [card.summary, card.body].filter(Boolean).join("\n\n");
    const result = await this.api.send(card.channel_id, text, card);
    return { platform_message_id: String(result.message_id) };
  }
}
