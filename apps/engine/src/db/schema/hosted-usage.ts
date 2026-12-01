import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { tenantId, timestamps } from "./_common.ts";
import { tenants } from "./identity.ts";

export const hostedTenantUsage = pgTable(
  "hosted_tenant_usage",
  {
    tenant_id: tenantId()
      .primaryKey()
      .references(() => tenants.id),
    logical_bytes: bigint("logical_bytes", { mode: "bigint" }).notNull().default(sql`0`),
    resource_counts: jsonb("resource_counts").$type<Record<string, string>>().notNull().default({}),
    ...timestamps,
  },
  (t) => [check("hosted_tenant_usage_bytes_check", sql`${t.logical_bytes} >= 0`)],
);
export const hostedTrialEntitlements = pgTable(
  "hosted_trial_entitlements",
  {
    tenant_id: tenantId()
      .primaryKey()
      .references(() => tenants.id, { onDelete: "cascade" }),
    owner_identity_id: uuid("owner_identity_id").notNull(),
    starts_at: timestamp("starts_at", { withTimezone: true }).notNull(),
    expires_at: timestamp("expires_at", { withTimezone: true }).notNull(),
    first_result_at: timestamp("first_result_at", { withTimezone: true }),
    message_limit: integer("message_limit").notNull().default(3),
    messages_used: integer("messages_used").notNull().default(0),
    ...timestamps,
  },
  (t) => [
    check("hosted_trial_entitlements_message_limit_check", sql`${t.message_limit} > 0`),
    check(
      "hosted_trial_entitlements_messages_used_check",
      sql`${t.messages_used} >= 0 AND ${t.messages_used} <= ${t.message_limit}`,
    ),
    check("hosted_trial_entitlements_window_check", sql`${t.starts_at} < ${t.expires_at}`),
    uniqueIndex("hosted_trial_entitlements_owner_identity_key").on(t.owner_identity_id),
  ],
);

export const hostedTrialTurnReservations = pgTable(
  "hosted_trial_turn_reservations",
  {
    tenant_id: tenantId().references(() => tenants.id, { onDelete: "cascade" }),
    idempotency_key: text("idempotency_key").notNull(),
    reserved_eur: numeric("reserved_eur", { precision: 12, scale: 6, mode: "number" }).notNull(),
    consumes_message: integer("consumes_message").notNull().default(0),
    state: text("state").$type<"reserved" | "committed" | "refunded">().notNull(),
    lease_until: timestamp("lease_until", { withTimezone: true }).notNull(),
    ...timestamps,
  },
  (t) => [
    primaryKey({
      name: "hosted_trial_turn_reservations_pk",
      columns: [t.tenant_id, t.idempotency_key],
    }),
    check("hosted_trial_turn_reservations_amount_check", sql`${t.reserved_eur} > 0`),
    check(
      "hosted_trial_turn_reservations_state_check",
      sql`${t.state} IN ('reserved', 'committed', 'refunded')`,
    ),
  ],
);
export const hostedTrialOperatorBudgets = pgTable(
  "hosted_trial_operator_budgets",
  {
    bucket: text("bucket").primaryKey(),
    reserved_eur: numeric("reserved_eur", { precision: 12, scale: 6, mode: "number" })
      .notNull()
      .default(0),
    updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("hosted_trial_operator_budgets_amount_check", sql`${t.reserved_eur} >= 0`)],
);
