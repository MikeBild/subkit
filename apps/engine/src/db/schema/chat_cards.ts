import { sql } from "drizzle-orm";
import {
  check,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { tenantId, timestamps } from "./_common.ts";
import { conversationElicitations } from "./conversation_elicitations.ts";
import { conversations } from "./conversations.ts";
import { tenants } from "./identity.ts";

export const CHAT_CARD_STATES = [
  "open",
  "fulfilled",
  "superseded",
  "expired",
  "cancelled",
] as const;
export type ChatCardState = (typeof CHAT_CARD_STATES)[number];

export const CHAT_CARD_KINDS = [
  "confirm",
  "choice",
  "multi",
  "text",
  "form",
  "support",
  "status",
  "result",
] as const;
export type ChatCardKind = (typeof CHAT_CARD_KINDS)[number];

export const chatCards = pgTable(
  "chat_cards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenant_id: tenantId().references(() => tenants.id, { onDelete: "cascade" }),
    conversation_id: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    elicitation_id: uuid("elicitation_id").references(() => conversationElicitations.id, {
      onDelete: "cascade",
    }),
    kind: text("kind").$type<ChatCardKind>().notNull(),
    state: text("state").$type<ChatCardState>().notNull().default("open"),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    action: text("action"),
    answer: jsonb("answer"),
    reason: text("reason"),
    superseded_by: uuid("superseded_by"),
    subject_type: text("subject_type"),
    subject_id: uuid("subject_id"),
    acting_since: timestamp("acting_since", { withTimezone: true }),
    resolved_by: uuid("resolved_by"),
    resolved_at: timestamp("resolved_at", { withTimezone: true }),
    expires_at: timestamp("expires_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index("chat_cards_conversation_idx").on(t.tenant_id, t.conversation_id, t.created_at),
    uniqueIndex("chat_cards_elicitation_uidx").on(t.elicitation_id),
    index("chat_cards_subject_idx").on(t.tenant_id, t.subject_type, t.subject_id),
    uniqueIndex("chat_cards_execution_subject_uidx")
      .on(t.tenant_id, t.subject_type, t.subject_id)
      .where(sql`${t.subject_type} = 'execution'`),
    check(
      "chat_cards_state_check",
      sql`${t.state} IN ('open', 'fulfilled', 'superseded', 'expired', 'cancelled')`,
    ),
    check(
      "chat_cards_kind_check",
      sql`${t.kind} IN ('confirm', 'choice', 'multi', 'text', 'form', 'support', 'status', 'result')`,
    ),
    check("chat_cards_action_length_check", sql`${t.action} IS NULL OR length(${t.action}) <= 64`),
    check("chat_cards_reason_length_check", sql`${t.reason} IS NULL OR length(${t.reason}) <= 200`),
  ],
);

export type ChatCardRow = typeof chatCards.$inferSelect;
