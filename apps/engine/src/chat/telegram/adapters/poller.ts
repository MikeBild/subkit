import { setTimeout as delay } from "node:timers/promises";
import { and, eq, sql } from "drizzle-orm";
import type { PgBoss } from "pg-boss";
import { chatIdentities, type Db, telegramBots, withSystemScope } from "../../../db/index.ts";
import { logger } from "../../../logging/index.ts";
import { CHAT_EVENT_QUEUE } from "../../../queue/index.ts";
import { resolveVaultHandle } from "../../../vault/index.ts";
import type { ChatEvent } from "../../types.ts";
import { telegramEvent } from "../adapter.ts";
import { TelegramBotApi, type TelegramUpdate } from "../bot-api.ts";
import { botVaultName, consumeTelegramPairing, telegramStartCode } from "../persistence/pairing.ts";

export interface TelegramPollerOptions {
  db: Db;
  api: Pick<TelegramBotApi, "getUpdates" | "send">;
  bot_id: string;
  offset?: number;
  saveOffset?(offset: number): Promise<void>;
  enqueue(event: ChatEvent): Promise<void>;
}

export interface TelegramPollingDeps {
  apiForBot?: (
    bot: typeof telegramBots.$inferSelect,
  ) => Promise<Pick<TelegramBotApi, "getUpdates" | "send"> | null>;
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
      await this.handle(update);
      const nextOffset = update.update_id + 1;
      await this.opts.saveOffset?.(nextOffset);
      this.offset = nextOffset;
    }
  }

  private async handle(update: TelegramUpdate): Promise<void> {
    const event = telegramEvent(update, this.opts.bot_id);
    if (!event) return;
    const code = event.text ? telegramStartCode(event.text) : null;
    if (code) {
      const paired = await consumeTelegramPairing(this.opts.db, {
        bot_id: this.opts.bot_id,
        chat_id: event.channel_id,
        code,
      });
      await this.opts.api.send(
        event.channel_id,
        paired.paired
          ? "Telegram is connected to your SubKit account."
          : "This pairing link is invalid or has expired.",
      );
      return;
    }
    // tenant-filter:exempt — this pre-tenant lookup is restricted to the
    // full paired identity tuple and only answers whether this sender is
    // bound. It never returns a tenant or person to Telegram.
    const [bound] = await withSystemScope(this.opts.db, "telegram paired sender lookup", (tx) =>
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
    if (bound) await this.opts.enqueue(event);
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
  const apiForBot =
    deps.apiForBot ??
    (async (bot: typeof telegramBots.$inferSelect) => {
      const secret = await resolveVaultHandle(db, {
        tenant_id: bot.tenant_id,
        environment: "prod",
        user_id: null,
        handle: { scope: "workspace", name: botVaultName(bot.bot_id), field: "token" },
      });
      return secret.ok ? new TelegramBotApi(secret.secret.value) : null;
    });
  const start = async (bot: typeof telegramBots.$inferSelect) => {
    if (controllers.has(bot.id)) return;
    const api = await apiForBot(bot);
    if (!api || stopped || controllers.has(bot.id)) return;
    const ctrl = new AbortController();
    controllers.set(bot.id, ctrl);
    const poller = new TelegramPoller({
      db,
      api,
      bot_id: bot.bot_id,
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
