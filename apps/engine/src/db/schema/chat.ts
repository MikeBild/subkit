import { INBOUND_CHAT_PLATFORMS } from "@shared/chat-platforms.ts";
import {
  bigint,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { bytea, tenantId, timestamps } from "./_common.ts";
import { conversations } from "./conversations.ts";
import { tenants, users } from "./identity.ts";

export const chatPlatformEnum = pgEnum("chat_platform", INBOUND_CHAT_PLATFORMS);

export const chatWorkspaces = pgTable(
  "chat_workspaces",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenant_id: tenantId().references(() => tenants.id, { onDelete: "cascade" }),
    platform: chatPlatformEnum("platform").notNull(),
    workspace_id: text("workspace_id").notNull(),
    default_channel: text("default_channel"),
    bot_ciphertext: bytea("bot_ciphertext").notNull(),
    bot_iv: bytea("bot_iv").notNull(),
    bot_auth_tag: bytea("bot_auth_tag").notNull(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("chat_workspaces_tenant_platform_workspace_key").on(
      t.tenant_id,
      t.platform,
      t.workspace_id,
    ),
    uniqueIndex("chat_workspaces_platform_workspace_global_key").on(t.platform, t.workspace_id),
  ],
);

export const chatIdentities = pgTable(
  "chat_identities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenant_id: tenantId().references(() => tenants.id, { onDelete: "cascade" }),
    user_id: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    platform: text("platform").notNull(),
    workspace_id: text("workspace_id").notNull(),
    platform_user_id: text("platform_user_id").notNull(),
    linked_at: timestamp("linked_at", { withTimezone: true }).defaultNow().notNull(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("chat_identities_platform_workspace_user_key").on(
      t.platform,
      t.workspace_id,
      t.platform_user_id,
    ),
  ],
);

export const telegramBots = pgTable(
  "telegram_bots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenant_id: tenantId().references(() => tenants.id, { onDelete: "cascade" }),
    bot_id: text("bot_id").notNull(),
    username: text("username").notNull(),
    vault_item_id: uuid("vault_item_id").notNull(),
    polling_offset: bigint("polling_offset", { mode: "number" }).notNull().default(0),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("telegram_bots_tenant_bot_key").on(t.tenant_id, t.bot_id),
    uniqueIndex("telegram_bots_bot_global_key").on(t.bot_id),
  ],
);

export const telegramPairingCodes = pgTable(
  "telegram_pairing_codes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenant_id: tenantId().references(() => tenants.id, { onDelete: "cascade" }),
    bot_id: text("bot_id").notNull(),
    user_id: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    code_sha256: text("code_sha256").notNull(),
    expires_at: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumed_at: timestamp("consumed_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("telegram_pairing_codes_hash_key").on(t.code_sha256),
    index("telegram_pairing_codes_bot_expiry_idx").on(t.bot_id, t.expires_at),
  ],
);

export const chatSessions = pgTable(
  "chat_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenant_id: tenantId().references(() => tenants.id, { onDelete: "cascade" }),
    workspace_id: uuid("workspace_id")
      .notNull()
      .references(() => chatWorkspaces.id, { onDelete: "cascade" }),
    thread_id: text("thread_id").notNull(),
    conversation_id: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    ...timestamps,
  },
  (t) => [uniqueIndex("chat_sessions_workspace_thread_key").on(t.workspace_id, t.thread_id)],
);

export const chatEventsSeen = pgTable(
  "chat_events_seen",
  {
    tenant_id: tenantId().references(() => tenants.id, { onDelete: "cascade" }),
    workspace_id: uuid("workspace_id")
      .notNull()
      .references(() => chatWorkspaces.id, { onDelete: "cascade" }),
    platform_event_id: text("platform_event_id").notNull(),
    seen_at: timestamp("seen_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("chat_events_seen_key").on(t.workspace_id, t.platform_event_id),
    index("chat_events_seen_seen_at_idx").on(t.seen_at),
  ],
);

export const chatDeliveries = pgTable(
  "chat_deliveries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenant_id: tenantId().references(() => tenants.id, { onDelete: "cascade" }),
    workspace_id: uuid("workspace_id")
      .notNull()
      .references(() => chatWorkspaces.id, { onDelete: "cascade" }),
    thread_id: text("thread_id"),
    kind: text("kind").notNull(),
    payload: jsonb("payload").notNull(),
    attempt: integer("attempt").default(0).notNull(),
    status: text("status").notNull(),
    created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("chat_deliveries_workspace_status_created_idx").on(
      t.workspace_id,
      t.status,
      t.created_at,
    ),
  ],
);
