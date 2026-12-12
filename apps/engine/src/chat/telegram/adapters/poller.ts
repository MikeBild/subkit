import { setTimeout as delay } from "node:timers/promises";
import { and, eq, sql } from "drizzle-orm";
import type { PgBoss } from "pg-boss";
import { type Db, telegramBots, withSystemScope } from "../../../db/index.ts";
import { logger } from "../../../logging/index.ts";
import { CHAT_EVENT_QUEUE } from "../../../queue/index.ts";
import { resolveVaultHandle } from "../../../vault/index.ts";
import { gatewayBinding } from "../../adapters/chat-sdk/factory.ts";
import { createTelegramGateway, type TelegramGateway } from "../../adapters/chat-sdk/telegram.ts";
import type { ChatEvent } from "../../types.ts";
import { TelegramBotApi } from "../bot-api.ts";
import { botVaultName } from "../persistence/pairing.ts";

export interface TelegramPollerOptions {
  api: Pick<TelegramBotApi, "getUpdates">;
  gateway: Pick<TelegramGateway, "ingestUpdate">;
  offset?: number;
  saveOffset?(offset: number): Promise<void>;
  enqueue(event: ChatEvent): Promise<void>;
}

export interface TelegramBotConnection {
  api: Pick<TelegramBotApi, "getUpdates">;
  gateway: Pick<TelegramGateway, "ingestUpdate">;
}

export interface TelegramPollingDeps {
  connectBot?: (bot: typeof telegramBots.$inferSelect) => Promise<TelegramBotConnection | null>;
  reconcileIntervalMs?: number;
}

export class TelegramPoller {
  private offset: number | undefined;
  constructor(private readonly opts: TelegramPollerOptions) {
    this.offset = opts.offset;
  }

  setOffset(offset: number): void {
    this.offset = offset;
  }

  async pollOnce(signal: AbortSignal): Promise<void> {
    const updates = await this.opts.api.getUpdates(this.offset, signal);
    for (const update of updates) {
      await this.opts.gateway.ingestUpdate(update, this.opts.enqueue);
      const nextOffset = update.update_id + 1;
      await this.opts.saveOffset?.(nextOffset);
      this.offset = nextOffset;
    }
  }
}

async function pollWithLease(
  db: Db,
  botId: string,
  refresh: () => Promise<number | null>,
  poll: (signal: AbortSignal) => Promise<void>,
  signal: AbortSignal,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const result = await tx.execute(
      sql<{
        locked: boolean;
      }>`select pg_try_advisory_xact_lock(hashtext(${`subkit:telegram:${botId}`})) as locked`,
    );
    if (!result.rows[0]?.locked) return false;
    if ((await refresh()) === null) return true;
    await poll(signal);
    return true;
  });
}

async function saveTelegramPollingOffset(
  db: Db,
  bot: typeof telegramBots.$inferSelect,
  offset: number,
) {
  await withSystemScope(db, "store Telegram polling offset", (tx) =>
    tx
      .update(telegramBots)
      .set({
        polling_offset: sql`greatest(${telegramBots.polling_offset}, ${offset})`,
        updated_at: new Date(),
      })
      .where(and(eq(telegramBots.tenant_id, bot.tenant_id), eq(telegramBots.id, bot.id))),
  );
}

export async function startTelegramPolling(
  db: Db,
  boss: Pick<PgBoss, "send">,
  deps: TelegramPollingDeps = {},
): Promise<() => void> {
  const controllers = new Map<string, AbortController>();
  let stopped = false;
  let reconciling = false;
  const connectBot =
    deps.connectBot ??
    (async (bot: typeof telegramBots.$inferSelect): Promise<TelegramBotConnection | null> => {
      const secret = await resolveVaultHandle(db, {
        tenant_id: bot.tenant_id,
        environment: "prod",
        user_id: null,
        handle: { scope: "workspace", name: botVaultName(bot.bot_id), field: "token" },
      });
      if (!secret.ok) return null;
      return {
        api: new TelegramBotApi(secret.secret.value),
        gateway: createTelegramGateway({
          db,
          binding: await gatewayBinding(db, bot.tenant_id, null),
          bot_id: bot.bot_id,
          token: secret.secret.value,
          vault_item_id: bot.vault_item_id,
        }),
      };
    });
  const start = async (bot: typeof telegramBots.$inferSelect) => {
    if (controllers.has(bot.id)) return;
    const connection = await connectBot(bot);
    if (!connection || stopped || controllers.has(bot.id)) return;
    const ctrl = new AbortController();
    controllers.set(bot.id, ctrl);
    const poller = new TelegramPoller({
      api: connection.api,
      gateway: connection.gateway,
      offset: bot.polling_offset,
      saveOffset: (offset) => saveTelegramPollingOffset(db, bot, offset),
      enqueue: async (event) => {
        await boss.send(CHAT_EVENT_QUEUE, { event });
      },
    });
    const refreshOffset = async (): Promise<number | null> => {
      const [current] = await withSystemScope(db, "refresh Telegram polling offset", (tx) =>
        tx
          .select({ offset: telegramBots.polling_offset })
          .from(telegramBots)
          .where(and(eq(telegramBots.tenant_id, bot.tenant_id), eq(telegramBots.id, bot.id)))
          .limit(1),
      );
      if (!current) {
        ctrl.abort();
        return null;
      }
      poller.setOffset(current.offset);
      return current.offset;
    };
    void (async () => {
      while (!ctrl.signal.aborted) {
        try {
          if (
            await pollWithLease(
              db,
              bot.bot_id,
              refreshOffset,
              (signal) => poller.pollOnce(signal),
              ctrl.signal,
            )
          )
            continue;
        } catch {
          if (ctrl.signal.aborted) break;
          logger.warn({
            module: "telegram",
            action: "poll.retry",
            tenant_id: bot.tenant_id,
            msg: "Telegram polling failed; retrying",
          });
        }
        try {
          await delay(1_000, undefined, { signal: ctrl.signal });
        } catch {
          if (ctrl.signal.aborted) break;
          logger.warn({
            module: "telegram",
            action: "poll.delay_failed",
            msg: "Polling retry timer failed",
          });
        }
      }
      controllers.delete(bot.id);
    })();
  };
  const reconcile = async () => {
    if (stopped || reconciling) return;
    reconciling = true;
    try {
      const bots = await withSystemScope(db, "discover installed Telegram bots", (tx) =>
        // tenant-filter:exempt — the engine starts a tenant-bound polling worker for each installed bot.
        tx.select().from(telegramBots),
      );
      const installed = new Set(bots.map((bot) => bot.id));
      for (const [id, ctrl] of controllers) if (!installed.has(id)) ctrl.abort();
      await Promise.all(bots.map(start));
    } finally {
      reconciling = false;
    }
  };
  await reconcile();
  const timer = setInterval(
    () =>
      void reconcile().catch(() =>
        logger.warn({
          module: "telegram",
          action: "reconcile.failed",
          msg: "Could not refresh installed Telegram bots",
        }),
      ),
    deps.reconcileIntervalMs ?? 1_000,
  );
  return () => {
    stopped = true;
    clearInterval(timer);
    controllers.forEach((controller) => {
      controller.abort();
    });
  };
}
