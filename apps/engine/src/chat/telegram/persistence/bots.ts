import { and, eq } from "drizzle-orm";
import { type Executor, telegramBots } from "../../../db/index.ts";

export function listTelegramBots(db: Executor, tenantId: string) {
  return db
    .select({ id: telegramBots.id, bot_id: telegramBots.bot_id, username: telegramBots.username })
    .from(telegramBots)
    .where(eq(telegramBots.tenant_id, tenantId));
}

export async function findTelegramBot(db: Executor, tenantId: string, botId: string) {
  const [bot] = await db
    .select({ username: telegramBots.username, vault_item_id: telegramBots.vault_item_id })
    .from(telegramBots)
    .where(and(eq(telegramBots.tenant_id, tenantId), eq(telegramBots.bot_id, botId)))
    .limit(1);
  return bot;
}
