import { expect, test } from "bun:test";
import { setTimeout as delay } from "node:timers/promises";
import { eq } from "drizzle-orm";
import { createConversationTestCtx } from "../../conversations/tests/setup.ts";
import { telegramBots } from "../../db/schema/index.ts";
import { startTelegramPolling } from "./adapters/poller.ts";
import { disconnectTelegramBot, installTelegramBot } from "./persistence/pairing.ts";

test("workers discover new installations, share one long poll and renew credentials after reinstall", async () => {
  const ctx = await createConversationTestCtx("telegram-poller");
  const db = ctx.testDb.db;
  const input = {
    principal: {
      provider: "test",
      kind: "user" as const,
      id: ctx.user_id,
      tenant_id: ctx.tenant_id,
      roles: ["admin"],
    },
    bot_id: "9911",
    username: "poll_test_bot",
    token: "9911:fixture",
  };
  const resolved: string[] = [];
  const started: string[] = [];
  const stopped: string[] = [];
  const stopWorkers: (() => void)[] = [];
  async function until(condition: () => boolean) {
    const limit = Date.now() + 4000;
    while (!condition() && Date.now() < limit) await delay(10);
    expect(condition()).toBe(true);
  }
  try {
    for (let i = 0; i < 2; i++) {
      stopWorkers.push(
        await startTelegramPolling(
          db,
          { send: async () => null },
          {
            reconcileIntervalMs: 20,
            apiForBot: async (bot) => {
              resolved.push(bot.id);
              return {
                async getUpdates(_offset, signal) {
                  started.push(bot.id);
                  await delay(60_000, undefined, { signal }).catch(() => {});
                  stopped.push(bot.id);
                  return [];
                },
                async send() {
                  return { message_id: 1 };
                },
              };
            },
          },
        ),
      );
    }
    const first = await installTelegramBot(db, input);
    await until(() => started.includes(first.id) && resolved.length >= 2);
    await delay(100);
    expect(resolved).toEqual([first.id, first.id]);
    expect(started).toEqual([first.id]);
    await disconnectTelegramBot(db, input);
    const second = await installTelegramBot(db, input);
    await until(() => stopped.includes(first.id) && started.includes(second.id));
    expect(started).toEqual([first.id, second.id]);
    for (const stop of stopWorkers) stop();
    await until(() => stopped.includes(second.id));
  } finally {
    for (const stop of stopWorkers) stop();
    await ctx.cleanup();
  }
}, 20_000);

test("continues from the persisted update offset after a polling worker restarts", async () => {
  const ctx = await createConversationTestCtx("telegram-poller-offset");
  const db = ctx.testDb.db;
  const input = {
    principal: {
      provider: "test",
      kind: "user" as const,
      id: ctx.user_id,
      tenant_id: ctx.tenant_id,
      roles: ["admin"],
    },
    bot_id: "9912",
    username: "offset_test_bot",
    token: "9912:fixture",
  };
  const bot = await installTelegramBot(db, input);
  const observedOffsets: number[] = [];
  let calls = 0;
  const api = {
    async getUpdates(offset: number | undefined, signal: AbortSignal) {
      observedOffsets.push(offset ?? 0);
      calls += 1;
      if (calls === 1)
        return [
          {
            update_id: 71,
            message: {
              chat: { id: 42, type: "private" as const },
              from: { id: 42, is_bot: false as const },
              text: "A normal message",
            },
          },
        ];
      await delay(60_000, undefined, { signal }).catch(() => {});
      return [];
    },
    async send() {
      return { message_id: 1 };
    },
  };
  const until = async (condition: () => boolean | Promise<boolean>) => {
    const deadline = Date.now() + 4_000;
    while (!(await condition()) && Date.now() < deadline) await delay(10);
    expect(await condition()).toBe(true);
  };
  const worker = await startTelegramPolling(
    db,
    { send: async () => null },
    {
      reconcileIntervalMs: 20,
      apiForBot: async () => api,
    },
  );
  try {
    await until(async () => {
      const [row] = await db
        .select({ offset: telegramBots.polling_offset })
        .from(telegramBots)
        .where(eq(telegramBots.id, bot.id));
      return row?.offset === 72;
    });
  } finally {
    worker();
  }
  await delay(30);
  const restarted = await startTelegramPolling(
    db,
    { send: async () => null },
    {
      reconcileIntervalMs: 20,
      apiForBot: async () => api,
    },
  );
  try {
    await until(() => observedOffsets.includes(72));
  } finally {
    restarted();
    await ctx.cleanup();
  }
}, 20_000);

test("a standby worker refreshes the stored offset when it takes over a live lease", async () => {
  const ctx = await createConversationTestCtx("telegram-poller-standby-offset");
  const db = ctx.testDb.db;
  const bot = await installTelegramBot(db, {
    principal: {
      provider: "test",
      kind: "user",
      id: ctx.user_id,
      tenant_id: ctx.tenant_id,
      roles: ["admin"],
    },
    bot_id: "9913",
    username: "standby_offset_bot",
    token: "9913:fixture",
  });
  let firstPoll = true;
  const standbyOffsets: number[] = [];
  const until = async (condition: () => boolean | Promise<boolean>) => {
    const deadline = Date.now() + 4_000;
    while (!(await condition()) && Date.now() < deadline) await delay(10);
    expect(await condition()).toBe(true);
  };
  const primary = await startTelegramPolling(
    db,
    { send: async () => null },
    {
      reconcileIntervalMs: 20,
      apiForBot: async () => ({
        async getUpdates(_offset, signal) {
          if (firstPoll) {
            firstPoll = false;
            return [
              {
                update_id: 88,
                message: {
                  chat: { id: 42, type: "private" as const },
                  from: { id: 42, is_bot: false as const },
                  text: "Persist this update",
                },
              },
            ];
          }
          await delay(60_000, undefined, { signal }).catch(() => {});
          return [];
        },
        async send() {
          return { message_id: 1 };
        },
      }),
    },
  );
  let standby: (() => void) | null = null;
  try {
    await until(async () => {
      const [row] = await db
        .select({ offset: telegramBots.polling_offset })
        .from(telegramBots)
        .where(eq(telegramBots.id, bot.id));
      return row?.offset === 89;
    });
    standby = await startTelegramPolling(
      db,
      { send: async () => null },
      {
        reconcileIntervalMs: 20,
        apiForBot: async () => ({
          async getUpdates(offset, signal) {
            standbyOffsets.push(offset ?? 0);
            await delay(60_000, undefined, { signal }).catch(() => {});
            return [];
          },
          async send() {
            return { message_id: 1 };
          },
        }),
      },
    );
    await delay(80);
    expect(standbyOffsets).toEqual([]);
    primary();
    await until(() => standbyOffsets.includes(89));
  } finally {
    primary();
    standby?.();
    await ctx.cleanup();
  }
}, 20_000);
