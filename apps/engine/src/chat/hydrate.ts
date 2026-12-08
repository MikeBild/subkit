import { AuditAction, auditAwait } from "../audit/index.ts";
import { getConfig } from "../config/index.ts";
import { decryptSecret } from "../crypto/index.ts";
import type { Db } from "../db/index.ts";
import { chatWorkspaces, tenants, withSystemScope } from "../db/index.ts";
import { logger } from "../logging/index.ts";
import { resolveVaultHandle } from "../vault/index.ts";
import { cockpitConversationLink } from "./adapters/chat-sdk/factory.ts";
import type { GatewayBinding } from "./adapters/chat-sdk/gateway.ts";
import { createSlackGateway } from "./adapters/chat-sdk/slack.ts";
import { createTelegramGateway } from "./adapters/chat-sdk/telegram.ts";
import { chatWorkspaceAad } from "./api.ts";
import { GoogleChatAdapter } from "./google/adapter.ts";
import type { ChatAdapterRegistry } from "./registry.ts";
import { TelegramBotApi } from "./telegram/bot-api.ts";
import { findTelegramBot } from "./telegram/persistence/bots.ts";
import { botVaultName } from "./telegram/persistence/pairing.ts";
import type { ChatPlatform } from "./types.ts";

const GOOGLE_CHAT_BASE_URL = "https://chat.googleapis.com";
const GOOGLE_CHAT_ENDPOINT = "/v1/chat/google/events";
const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_CHAT_ISSUER = "chat@system.gserviceaccount.com";
const GOOGLE_CHAT_JWKS_URL =
  "https://www.googleapis.com/service_accounts/v1/jwk/chat@system.gserviceaccount.com";

export function buildGoogleChatAdapterFromConfig(
  google: {
    client_email: string;
    private_key: string;
    audience: string;
  },
  bound?: { binding: GatewayBinding },
): GoogleChatAdapter {
  return new GoogleChatAdapter({
    ...(bound ? { binding: bound.binding } : {}),
    cockpitLink: cockpitConversationLink,
    endpointUrl: GOOGLE_CHAT_ENDPOINT,
    baseUrl: GOOGLE_CHAT_BASE_URL,
    tokenEndpoint: GOOGLE_TOKEN_ENDPOINT,
    clientEmail: google.client_email,
    privateKeyPem: google.private_key,
    jwksUrl: GOOGLE_CHAT_JWKS_URL,
    issuer: GOOGLE_CHAT_ISSUER,
    audience: google.audience,
  });
}

export interface HydrateOutcome {
  total: number;
  slack: number;
  google_chat: number;
  telegram: number;
  skipped: number;
  fallback_registered_for: ChatPlatform[];
}

export async function hydrateChatRegistry(
  db: Db,
  registry: ChatAdapterRegistry,
): Promise<HydrateOutcome> {
  const cfg = getConfig();
  const slackSigningSecret = cfg.platform.slack.signing_secret ?? "";
  const google = cfg.platform.googlechat;
  const googleCredsComplete = Boolean(google.client_email && google.private_key && google.audience);

  // tenant-filter:exempt — every tenant's chat_workspaces is hydrated
  // into one process-local registry at boot; the row already carries
  // `tenant_id` for downstream scoping.
  const { rows, languages } = await withSystemScope(
    db,
    "chat registry boot hydration",
    async (tx) => ({
      rows: await tx.select().from(chatWorkspaces),
      languages: new Map(
        (await tx.select({ id: tenants.id, language: tenants.language }).from(tenants)).map(
          (t) => [t.id, t.language] as const,
        ),
      ),
    }),
  );

  const outcome: HydrateOutcome = {
    total: rows.length,
    slack: 0,
    google_chat: 0,
    telegram: 0,
    skipped: 0,
    fallback_registered_for: [],
  };

  let slackFallbackPicked = false;
  let googleFallbackPicked = false;

  for (const row of rows) {
    const binding: GatewayBinding = {
      tenant_id: row.tenant_id,
      workspace_row_id: row.id,
      locale: languages.get(row.tenant_id) === "de" ? "de" : "en",
    };
    try {
      if (row.platform === "slack") {
        if (!slackSigningSecret) {
          logger.warn({
            module: "chat",
            action: "hydrate.skipped",
            msg: "slack workspace skipped — engine config platform.slack.signing_secret is empty",
            tenant_id: row.tenant_id,
            workspace_row_id: row.id,
            workspace_id_native: row.workspace_id,
          });
          await auditAwait(
            {
              tenant_id: row.tenant_id,
              actor_type: "system",
              actor_id: null,
              action: AuditAction.CHAT_WORKSPACE_HYDRATE_SKIPPED,
              resource_type: "chat_workspace",
              resource_id: row.id,
              result: "success",
              reason: "signing_secret_unset",
              metadata: {
                platform: row.platform,
                workspace_id: row.workspace_id,
              },
            },
            db,
          );
          outcome.skipped += 1;
          continue;
        }
        const botToken = decryptSecret(
          {
            ciphertext: row.bot_ciphertext,
            iv: row.bot_iv,
            auth_tag: row.bot_auth_tag,
          },
          chatWorkspaceAad(row.tenant_id, row.id),
        );
        const adapter = createSlackGateway({
          db,
          binding,
          signingSecret: slackSigningSecret,
          botToken,
          workspace_id: row.workspace_id,
          cockpitLink: cockpitConversationLink,
        });
        registry.registerInbound("slack", row.workspace_id, adapter);
        registry.register(
          {
            tenant_id: row.tenant_id,
            platform: "slack",
            workspace_id: row.workspace_id,
          },
          adapter,
        );
        if (!slackFallbackPicked) {
          registry.registerFallback("slack", adapter);
          outcome.fallback_registered_for.push("slack");
          slackFallbackPicked = true;
        }
        outcome.slack += 1;
        continue;
      }

      if (row.platform === "google_chat") {
        if (!googleCredsComplete) {
          logger.warn({
            module: "chat",
            action: "hydrate.skipped",
            msg: "google chat workspace skipped — platform.googlechat.{client_email,private_key,audience} incomplete",
            tenant_id: row.tenant_id,
            workspace_row_id: row.id,
            workspace_id_native: row.workspace_id,
          });
          await auditAwait(
            {
              tenant_id: row.tenant_id,
              actor_type: "system",
              actor_id: null,
              action: AuditAction.CHAT_WORKSPACE_HYDRATE_SKIPPED,
              resource_type: "chat_workspace",
              resource_id: row.id,
              result: "success",
              reason: "google_credentials_unset",
              metadata: {
                platform: row.platform,
                workspace_id: row.workspace_id,
              },
            },
            db,
          );
          outcome.skipped += 1;
          continue;
        }
        const googleAdapter = buildGoogleChatAdapterFromConfig(google, {
          binding,
        });
        registry.register(
          {
            tenant_id: row.tenant_id,
            platform: "google_chat",
            workspace_id: row.workspace_id,
          },
          googleAdapter,
        );
        if (!googleFallbackPicked) {
          registry.registerFallback("google_chat", googleAdapter);
          outcome.fallback_registered_for.push("google_chat");
          googleFallbackPicked = true;
        }
        outcome.google_chat += 1;
        continue;
      }

      if (row.platform === "telegram") {
        const botId = row.workspace_id.split(":", 1)[0];
        if (!botId) {
          outcome.skipped += 1;
          continue;
        }
        const bot = await withSystemScope(db, "telegram bot lookup for hydration", (tx) =>
          findTelegramBot(tx, row.tenant_id, botId),
        );
        if (!bot) {
          outcome.skipped += 1;
          continue;
        }
        const secret = await resolveVaultHandle(db, {
          tenant_id: row.tenant_id,
          environment: "prod",
          user_id: null,
          handle: { scope: "workspace", name: botVaultName(botId), field: "token" },
        });
        if (!secret.ok) {
          outcome.skipped += 1;
          continue;
        }
        const token = secret.secret.value;
        if (cfg.platform.telegram.mode === "webhook" && cfg.platform.telegram.webhook_url) {
          await new TelegramBotApi(token).setWebhook(cfg.platform.telegram.webhook_url);
        }
        const adapter = createTelegramGateway({
          db,
          binding,
          bot_id: botId,
          token,
          vault_item_id: bot.vault_item_id,
          cockpitLink: cockpitConversationLink,
        });
        registry.registerInbound("telegram", adapter.webhookSecret, adapter);
        registry.register(
          { tenant_id: row.tenant_id, platform: "telegram", workspace_id: row.workspace_id },
          adapter,
        );
        outcome.telegram += 1;
        continue;
      }

      outcome.skipped += 1;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.warn({
        module: "chat",
        action: "hydrate.failed",
        msg: "chat workspace failed to hydrate — skipping",
        tenant_id: row.tenant_id,
        workspace_row_id: row.id,
        platform: row.platform,
        error: message,
      });
      await auditAwait(
        {
          tenant_id: row.tenant_id,
          actor_type: "system",
          actor_id: null,
          action: AuditAction.CHAT_WORKSPACE_HYDRATE_SKIPPED,
          resource_type: "chat_workspace",
          resource_id: row.id,
          result: "success",
          reason: "hydrate_failed",
          metadata: {
            platform: row.platform,
            workspace_id_native: row.workspace_id,
            error: message,
          },
        },
        db,
      );
      outcome.skipped += 1;
    }
  }

  logger.info({
    module: "chat",
    action: "hydrate.completed",
    msg: "chat adapter registry hydrated",
    total: outcome.total,
    slack: outcome.slack,
    google_chat: outcome.google_chat,
    telegram: outcome.telegram,
    skipped: outcome.skipped,
    fallback_registered_for: outcome.fallback_registered_for,
  });

  return outcome;
}

const REHYDRATE_COOLDOWN_MS = 30_000;
let lastRehydrateAt = 0;
let rehydrateInFlight: Promise<void> | null = null;

export async function ensureChatRegistryHydrated(
  db: Db,
  registry: ChatAdapterRegistry,
  options: { force?: boolean } = {},
): Promise<void> {
  if (rehydrateInFlight) return rehydrateInFlight;
  if (!options.force && Date.now() - lastRehydrateAt < REHYDRATE_COOLDOWN_MS) return;
  rehydrateInFlight = (async () => {
    try {
      await hydrateChatRegistry(db, registry);
    } catch (err) {
      logger.warn({
        module: "chat",
        action: "rehydrate.failed",
        msg: "lazy chat-registry rehydrate failed",
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      lastRehydrateAt = Date.now();
      rehydrateInFlight = null;
    }
  })();
  return rehydrateInFlight;
}

export function _resetChatRehydrateStateForTests(): void {
  lastRehydrateAt = 0;
  rehydrateInFlight = null;
}
