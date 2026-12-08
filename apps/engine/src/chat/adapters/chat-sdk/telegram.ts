import { TelegramAdapter } from "@chat-adapter/telegram";
import { and, eq } from "drizzle-orm";
import { chatIdentities, type Db, withSystemScope } from "../../../db/index.ts";
import type { ChannelTarget } from "../../gateway.ts";
import { CHANNEL_NOTICES } from "../../i18n/channel-notices.ts";
import { telegramWebhookSecret } from "../../telegram/bot-api.ts";
import { consumeTelegramPairing, telegramStartCode } from "../../telegram/persistence/pairing.ts";
import type { ChatEvent } from "../../types.ts";
import { ChatSdkGateway, type GatewayBinding, type PlatformCodec } from "./gateway.ts";
import { chatSdkLogger } from "./logger.ts";
import { PgChatState } from "./state.ts";

export const TELEGRAM_SECRET_HEADER = "x-telegram-bot-api-secret-token";

export interface TelegramGatewayOptions {
  readonly db: Db;
  readonly binding: GatewayBinding;
  readonly bot_id: string;
  readonly token: string;
  readonly vault_item_id: string | null;
  readonly apiUrl?: string | undefined;
  readonly cockpitLink?: (conversation_id: string) => string | undefined;
}

const PRIVATE_CHAT = /^[1-9]\d*$/;

function telegramMessageId(raw: unknown): string | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const id: unknown = Reflect.get(raw, "message_id");
  return typeof id === "number" || typeof id === "string" ? String(id) : undefined;
}

async function senderIsPaired(db: Db, event: ChatEvent): Promise<boolean> {
  // tenant-filter:exempt — answers only whether the full paired identity tuple exists; it never returns a tenant or person to Telegram.
  const [bound] = await withSystemScope(db, "telegram paired sender lookup", (tx) =>
    tx
      .select({ id: chatIdentities.id })
      .from(chatIdentities)
      .where(
        and(
          eq(chatIdentities.platform, "telegram"),
          eq(chatIdentities.workspace_id, event.workspace_id),
          eq(chatIdentities.platform_user_id, event.user_id),
        ),
      )
      .limit(1),
  );
  return bound !== undefined;
}

function telegramCodec(adapter: TelegramAdapter, opts: TelegramGatewayOptions): PlatformCodec {
  return {
    platform: "telegram",
    channel: "telegram",
    reactions: { received: "eyes", done: "thumbs_up", failed: "thumbs_down" },
    address(threadId, _raw, userId) {
      if (!threadId) return null;
      const { chatId } = adapter.decodeThreadId(threadId);
      if (!PRIVATE_CHAT.test(chatId) || chatId !== userId) return null;
      return {
        workspace_id: `${opts.bot_id}:${chatId}`,
        channel_id: chatId,
        is_direct_message: true,
      };
    },
    threadId(target: ChannelTarget) {
      if (!PRIVATE_CHAT.test(target.channel_id))
        throw new Error("A private Telegram chat is required");
      return adapter.encodeThreadId({ chatId: target.channel_id });
    },
    eventKey(kind, id, raw) {
      const message_id = kind === "slash" ? telegramMessageId(raw) : undefined;
      return `${kind}:${message_id ?? id}`;
    },
    async intercept(event) {
      const code = event.text ? telegramStartCode(event.text) : null;
      if (code) {
        const notices = CHANNEL_NOTICES[opts.binding.locale];
        const paired = await consumeTelegramPairing(opts.db, {
          bot_id: opts.bot_id,
          chat_id: event.channel_id,
          code,
        });
        await adapter.postMessage(
          adapter.encodeThreadId({ chatId: event.channel_id }),
          paired.paired ? notices.telegramPaired : notices.telegramInvalidPairing,
        );
        return true;
      }
      return !(await senderIsPaired(opts.db, event));
    },
  };
}

export class TelegramGateway extends ChatSdkGateway {
  constructor(
    adapter: TelegramAdapter,
    options: TelegramGatewayOptions,
    readonly bot_id: string,
    readonly vault_item_id: string | null,
    readonly webhookSecret: string,
  ) {
    super({
      db: options.db,
      adapter,
      codec: telegramCodec(adapter, options),
      state: new PgChatState(options.db, {
        tenant_id: options.binding.tenant_id,
        scope: options.binding.workspace_row_id ?? `telegram:${options.bot_id}`,
      }),
      binding: options.binding,
      userName: "subkit",
      ...(options.cockpitLink ? { cockpitLink: options.cockpitLink } : {}),
    });
  }

  ingestUpdate(update: unknown, enqueue: (event: ChatEvent) => Promise<void>): Promise<Response> {
    return this.ingest(
      new Request("https://telegram.invalid/updates", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          [TELEGRAM_SECRET_HEADER]: this.webhookSecret,
        },
        body: JSON.stringify(update),
      }),
      { enqueue },
    );
  }
}

export function createTelegramGateway(opts: TelegramGatewayOptions): TelegramGateway {
  const secret = telegramWebhookSecret(opts.token);
  const adapter = new TelegramAdapter({
    botToken: opts.token,
    secretToken: secret,
    mode: "webhook",
    allowedUserIds: [],
    persistThreadHistory: false,
    logger: chatSdkLogger("telegram"),
    ...(opts.apiUrl ? { apiUrl: opts.apiUrl } : {}),
  });
  return new TelegramGateway(adapter, opts, opts.bot_id, opts.vault_item_id, secret);
}
