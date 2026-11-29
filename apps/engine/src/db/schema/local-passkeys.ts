import { bigint, boolean, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { bytea, tenantId, timestamps } from "./_common.ts";
import { tenants, users } from "./identity.ts";

export const localPasskeys = pgTable("local_passkeys", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenant_id: tenantId().references(() => tenants.id, { onDelete: "cascade" }),
  user_id: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  credential_id: text("credential_id").notNull().unique(),
  public_key: bytea("public_key").notNull(),
  counter: bigint("counter", { mode: "number" }).notNull().default(0),
  transports: jsonb("transports").$type<string[]>().notNull().default([]),
  device_type: text("device_type").notNull(),
  backed_up: boolean("backed_up").notNull().default(false),
  last_used_at: timestamp("last_used_at", { withTimezone: true }),
  ...timestamps,
});

export const localPasskeyChallenges = pgTable("local_passkey_challenges", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenant_id: tenantId().references(() => tenants.id, { onDelete: "cascade" }),
  user_id: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  challenge: text("challenge").notNull(),
  login_state: text("login_state"),
  expires_at: timestamp("expires_at", { withTimezone: true }).notNull(),
  consumed_at: timestamp("consumed_at", { withTimezone: true }),
  ...timestamps,
});
