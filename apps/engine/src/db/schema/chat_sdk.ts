import { sql } from "drizzle-orm";
import {
  check,
  index,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { tenantId } from "./_common.ts";
import { chatWorkspaces } from "./chat.ts";
import { chatCards } from "./chat_cards.ts";
import { tenants } from "./identity.ts";

export const chatSdkState = pgTable(
  "chat_sdk_state",
  {
    tenant_id: tenantId().references(() => tenants.id, { onDelete: "cascade" }),
    scope: text("scope").notNull(),
    key: text("key").notNull(),
    value: jsonb("value").notNull(),
    expires_at: timestamp("expires_at", { withTimezone: true }),
    updated_at: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenant_id, t.scope, t.key] }),
    index("chat_sdk_state_expiry_idx").on(t.expires_at),
    check("chat_sdk_state_scope_length_check", sql`length(${t.scope}) <= 80`),
    check("chat_sdk_state_key_length_check", sql`length(${t.key}) <= 512`),
    check("chat_sdk_state_value_size_check", sql`octet_length(${t.value}::text) <= 262144`),
  ],
);

export const chatCardMessages = pgTable(
  "chat_card_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenant_id: tenantId().references(() => tenants.id, { onDelete: "cascade" }),
    card_id: uuid("card_id")
      .notNull()
      .references(() => chatCards.id, { onDelete: "cascade" }),
    workspace_id: uuid("workspace_id")
      .notNull()
      .references(() => chatWorkspaces.id, { onDelete: "cascade" }),
    ref: text("ref").notNull(),
    thread_id: text("thread_id").notNull(),
    message_id: text("message_id").notNull(),
    created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("chat_card_messages_ref_uidx").on(t.tenant_id, t.workspace_id, t.ref),
    index("chat_card_messages_card_idx").on(t.tenant_id, t.card_id),
    check("chat_card_messages_ref_check", sql`${t.ref} ~ '^[A-Za-z0-9_-]{1,12}$'`),
    check("chat_card_messages_thread_length_check", sql`length(${t.thread_id}) <= 512`),
    check("chat_card_messages_message_length_check", sql`length(${t.message_id}) <= 256`),
  ],
);
