import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, like } from "drizzle-orm";
import { AuditAction, actorOf, auditAwait } from "../../../audit/index.ts";
import type { ResolvedPrincipal } from "../../../auth/index.ts";
import { encryptSecret } from "../../../crypto/index.ts";
import {
  chatIdentities,
  chatWorkspaces,
  type Db,
  telegramBots,
  telegramPairingCodes,
  withSystemScope,
  withTenantScope,
} from "../../../db/index.ts";
import { createVaultItem, deleteVaultItem } from "../../../vault/index.ts";
import { chatWorkspaceAad } from "../../api.ts";

const PAIRING_TTL_MS = 15 * 60 * 1000;

export function botVaultName(botId: string): string {
  return `telegram-bot-${botId}`;
}

function codeHash(code: string): string {
  return createHash("sha256").update(code).digest("hex");
}

function pairingCode(): string {
  return randomBytes(24).toString("base64url");
}

export function telegramWorkspaceId(botId: string, chatId: string): string {
  return `${botId}:${chatId}`;
}

export function telegramStartCode(text: string): string | null {
  const match = /^\/start\s+([A-Za-z0-9_-]{24,64})\s*$/u.exec(text);
  return match?.[1] ?? null;
}

export async function installTelegramBot(
  db: Db,
  input: { principal: ResolvedPrincipal; bot_id: string; username: string; token: string },
): Promise<typeof telegramBots.$inferSelect> {
  const { principal, bot_id, username, token } = input;
  return withTenantScope(db, principal.tenant_id, async (tx) => {
    const vault = await createVaultItem(tx, {
      tenant_id: principal.tenant_id,
      actor: actorOf(principal),
      viewer: {
        user_id: principal.kind === "user" ? principal.id : null,
        permissions: new Set(["vault:read", "vault:write"]),
      },
      kind: "secret",
      name: botVaultName(bot_id),
      scope: "workspace",
      environment: "prod",
      description: "Telegram bot access token",
      value: { kind: "secret", token },
    });
    const inserted = await tx
      .insert(telegramBots)
      .values({
        tenant_id: principal.tenant_id,
        bot_id,
        username,
        vault_item_id: vault.id,
      })
      .onConflictDoNothing()
      .returning();
    const row = inserted[0];
    if (!row) throw new Error("Telegram bot is already installed");
    return row;
  });
}

export async function createTelegramPairing(
  db: Db,
  input: { principal: ResolvedPrincipal; bot_id: string; username: string },
): Promise<{ code: string; expires_at: Date; deep_link: string }> {
  const code = pairingCode();
  const expires_at = new Date(Date.now() + PAIRING_TTL_MS);
  await withTenantScope(db, input.principal.tenant_id, async (tx) => {
    const [bot] = await tx
      .select({ id: telegramBots.id })
      .from(telegramBots)
      .where(
        and(
          eq(telegramBots.tenant_id, input.principal.tenant_id),
          eq(telegramBots.bot_id, input.bot_id),
        ),
      )
      .limit(1);
    if (!bot) throw new Error("Telegram bot is not installed for this tenant");
    await tx.insert(telegramPairingCodes).values({
      tenant_id: input.principal.tenant_id,
      bot_id: input.bot_id,
      user_id: input.principal.id,
      code_sha256: codeHash(code),
      expires_at,
    });
  });
  return { code, expires_at, deep_link: `https://t.me/${input.username}?start=${code}` };
}

export async function disconnectTelegramBot(
  db: Db,
  input: { principal: ResolvedPrincipal; bot_id: string },
): Promise<boolean> {
  const tenant = input.principal.tenant_id;
  return withTenantScope(db, tenant, async (tx) => {
    const [bot] = await tx
      .select()
      .from(telegramBots)
      .where(and(eq(telegramBots.tenant_id, tenant), eq(telegramBots.bot_id, input.bot_id)))
      .for("update");
    if (!bot) return false;
    const privateChats = `${bot.bot_id}:%`;
    await tx
      .delete(chatIdentities)
      .where(
        and(
          eq(chatIdentities.tenant_id, tenant),
          eq(chatIdentities.platform, "telegram"),
          like(chatIdentities.workspace_id, privateChats),
        ),
      );
    await tx
      .delete(chatWorkspaces)
      .where(
        and(
          eq(chatWorkspaces.tenant_id, tenant),
          eq(chatWorkspaces.platform, "telegram"),
          like(chatWorkspaces.workspace_id, privateChats),
        ),
      );
    await tx
      .delete(telegramPairingCodes)
      .where(
        and(
          eq(telegramPairingCodes.tenant_id, tenant),
          eq(telegramPairingCodes.bot_id, bot.bot_id),
        ),
      );
    await tx
      .delete(telegramBots)
      .where(and(eq(telegramBots.tenant_id, tenant), eq(telegramBots.id, bot.id)));
    await deleteVaultItem(tx, {
      tenant_id: tenant,
      id: bot.vault_item_id,
      actor: actorOf(input.principal),
      viewer: {
        user_id: input.principal.kind === "user" ? input.principal.id : null,
        permissions: new Set(["vault:read", "vault:delete"]),
      },
    });
    return true;
  });
}

export type TelegramPairingResult =
  | { paired: true; tenant_id: string; user_id: string; workspace_id: string }
  | { paired: false; reason: "invalid_or_expired" | "already_used" | "foreign_bot" };

export async function consumeTelegramPairing(
  db: Db,
  input: { bot_id: string; chat_id: string; code: string },
): Promise<TelegramPairingResult> {
  const hash = codeHash(input.code);
  // tenant-filter:exempt — the pairing code is the capability and its hash is
  // globally unique. We reveal no tenant data for an unknown hash.
  const [pairing] = await withSystemScope(db, "telegram pairing capability lookup", (tx) =>
    tx
      .select()
      .from(telegramPairingCodes)
      .where(eq(telegramPairingCodes.code_sha256, hash))
      .limit(1),
  );
  if (!pairing) return { paired: false, reason: "invalid_or_expired" };
  if (pairing.bot_id !== input.bot_id) return { paired: false, reason: "foreign_bot" };

  return withTenantScope(db, pairing.tenant_id, async (tx) => {
    const now = new Date();
    const burned = await tx
      .update(telegramPairingCodes)
      .set({ consumed_at: now, updated_at: now })
      .where(
        and(
          eq(telegramPairingCodes.id, pairing.id),
          isNull(telegramPairingCodes.consumed_at),
          gt(telegramPairingCodes.expires_at, now),
        ),
      )
      .returning();
    if (!burned[0]) {
      return {
        paired: false,
        reason: pairing.consumed_at ? "already_used" : "invalid_or_expired",
      };
    }
    const [bot] = await tx
      .select()
      .from(telegramBots)
      .where(
        and(eq(telegramBots.tenant_id, pairing.tenant_id), eq(telegramBots.bot_id, input.bot_id)),
      )
      .limit(1);
    if (!bot) return { paired: false, reason: "foreign_bot" };
    const workspace_id = telegramWorkspaceId(input.bot_id, input.chat_id);
    const placeholder = encryptSecret("__placeholder__");
    const created = await tx
      .insert(chatWorkspaces)
      .values({
        tenant_id: pairing.tenant_id,
        platform: "telegram",
        workspace_id,
        default_channel: input.chat_id,
        bot_ciphertext: placeholder.ciphertext,
        bot_iv: placeholder.iv,
        bot_auth_tag: placeholder.auth_tag,
      })
      .onConflictDoNothing()
      .returning();
    const workspace = created[0];
    if (!workspace) return { paired: false, reason: "already_used" };
    const encrypted = encryptSecret(
      "__telegram_token_in_vault__",
      chatWorkspaceAad(pairing.tenant_id, workspace.id),
    );
    await tx
      .update(chatWorkspaces)
      .set({
        bot_ciphertext: encrypted.ciphertext,
        bot_iv: encrypted.iv,
        bot_auth_tag: encrypted.auth_tag,
      })
      .where(eq(chatWorkspaces.id, workspace.id));
    await tx.insert(chatIdentities).values({
      tenant_id: pairing.tenant_id,
      user_id: pairing.user_id,
      platform: "telegram",
      workspace_id,
      platform_user_id: input.chat_id,
    });
    await auditAwait(
      {
        tenant_id: pairing.tenant_id,
        actor_type: "user",
        actor_id: pairing.user_id,
        action: AuditAction.CHAT_IDENTITY_LINKED,
        resource_type: "chat_identity",
        resource_id: pairing.user_id,
        result: "success",
        metadata: { kind: "telegram_pairing", platform: "telegram", bot_id: input.bot_id },
      },
      tx,
    );
    return { paired: true, tenant_id: pairing.tenant_id, user_id: pairing.user_id, workspace_id };
  });
}
