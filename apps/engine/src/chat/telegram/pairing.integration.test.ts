import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import {
  type ConversationTestCtx,
  createConversationTestCtx,
} from "../../conversations/tests/setup.ts";
import { decryptSecret } from "../../crypto/index.ts";
import {
  chatIdentities,
  chatWorkspaces,
  telegramPairingCodes,
  vaultItems,
} from "../../db/schema/index.ts";
import { chatWorkspaceAad } from "../api.ts";
import {
  consumeTelegramPairing,
  createTelegramPairing,
  disconnectTelegramBot,
  installTelegramBot,
} from "./persistence/pairing.ts";

let ctx: ConversationTestCtx;
const principal = () => ({
  provider: "test",
  kind: "user" as const,
  id: ctx.user_id,
  tenant_id: ctx.tenant_id,
  roles: ["admin"],
});

beforeAll(async () => {
  ctx = await createConversationTestCtx("telegram-pair");
  await installTelegramBot(ctx.testDb.db, {
    principal: principal(),
    bot_id: "123",
    username: "subkit_test_bot",
    token: "123:testtoken",
  });
});
afterAll(async () => {
  await ctx?.cleanup();
});

describe("Telegram pairing", () => {
  test("disconnect removes the bot secret and private binding and permits a fresh installation", async () => {
    const db = ctx.testDb.db;
    const input = {
      principal: principal(),
      bot_id: "9911",
      username: "another_test_bot",
      token: "9911:fixture",
    };
    const bot = await installTelegramBot(db, input);
    const pair = await createTelegramPairing(db, input);
    expect(
      (await consumeTelegramPairing(db, { bot_id: input.bot_id, chat_id: "202", code: pair.code }))
        .paired,
    ).toBe(true);
    expect(await disconnectTelegramBot(db, input)).toBe(true);
    expect(
      await db
        .select({ id: vaultItems.id })
        .from(vaultItems)
        .where(eq(vaultItems.id, bot.vault_item_id)),
    ).toEqual([]);
    expect(
      await db
        .select({ id: chatIdentities.id })
        .from(chatIdentities)
        .where(eq(chatIdentities.workspace_id, "9911:202")),
    ).toEqual([]);
    expect((await installTelegramBot(db, input)).vault_item_id).not.toBe(bot.vault_item_id);
  });
  test("binds one private chat exactly once and never persists the bot token in chat workspaces", async () => {
    const pair = await createTelegramPairing(ctx.testDb.db, {
      principal: principal(),
      bot_id: "123",
      username: "subkit_test_bot",
    });
    const bound = await consumeTelegramPairing(ctx.testDb.db, {
      bot_id: "123",
      chat_id: "456",
      code: pair.code,
    });
    expect(bound).toMatchObject({
      paired: true,
      tenant_id: ctx.tenant_id,
      user_id: ctx.user_id,
      workspace_id: "123:456",
    });
    expect(
      await consumeTelegramPairing(ctx.testDb.db, {
        bot_id: "123",
        chat_id: "457",
        code: pair.code,
      }),
    ).toEqual({ paired: false, reason: "already_used" });
    const [workspace] = await ctx.testDb.db
      .select()
      .from(chatWorkspaces)
      .where(
        and(eq(chatWorkspaces.platform, "telegram"), eq(chatWorkspaces.workspace_id, "123:456")),
      );
    if (!workspace) throw new Error("Paired workspace missing");
    expect(
      decryptSecret(
        {
          ciphertext: workspace.bot_ciphertext,
          iv: workspace.bot_iv,
          auth_tag: workspace.bot_auth_tag,
        },
        chatWorkspaceAad(ctx.tenant_id, workspace.id),
      ),
    ).toBe("__telegram_token_in_vault__");
    const [identity] = await ctx.testDb.db
      .select()
      .from(chatIdentities)
      .where(eq(chatIdentities.workspace_id, "123:456"));
    expect(identity?.user_id).toBe(ctx.user_id);
  });

  test("an expired code cannot create a chat identity", async () => {
    const pair = await createTelegramPairing(ctx.testDb.db, {
      principal: principal(),
      bot_id: "123",
      username: "subkit_test_bot",
    });
    await ctx.testDb.db
      .update(telegramPairingCodes)
      .set({ expires_at: new Date(Date.now() - 1) })
      .where(
        eq(telegramPairingCodes.code_sha256, createHash("sha256").update(pair.code).digest("hex")),
      );
    expect(
      await consumeTelegramPairing(ctx.testDb.db, {
        bot_id: "123",
        chat_id: "458",
        code: pair.code,
      }),
    ).toEqual({ paired: false, reason: "invalid_or_expired" });
  });

  test("rejects a valid code presented to a different bot without burning it", async () => {
    const pair = await createTelegramPairing(ctx.testDb.db, {
      principal: principal(),
      bot_id: "123",
      username: "subkit_test_bot",
    });
    expect(
      await consumeTelegramPairing(ctx.testDb.db, {
        bot_id: "999",
        chat_id: "999",
        code: pair.code,
      }),
    ).toEqual({ paired: false, reason: "foreign_bot" });
    const [stored] = await ctx.testDb.db
      .select()
      .from(telegramPairingCodes)
      .where(
        eq(telegramPairingCodes.code_sha256, createHash("sha256").update(pair.code).digest("hex")),
      );
    expect(stored?.consumed_at).toBeNull();
  });
});
