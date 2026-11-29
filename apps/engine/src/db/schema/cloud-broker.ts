import { index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const cloudBrokerInstances = pgTable("cloud_broker_instances", {
  id: uuid("id").primaryKey(),
  signing_public_key: jsonb("signing_public_key").notNull(),
  transport_public_key: jsonb("transport_public_key").notNull(),
  revoked_at: timestamp("revoked_at", { withTimezone: true }),
  created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const cloudBrokerDeliveries = pgTable(
  "cloud_broker_deliveries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    instance_id: uuid("instance_id")
      .notNull()
      .references(() => cloudBrokerInstances.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    envelope: jsonb("envelope").notNull(),
    nonce_sha256: text("nonce_sha256").notNull(),
    consumed_at: timestamp("consumed_at", { withTimezone: true }),
    expires_at: timestamp("expires_at", { withTimezone: true }).notNull(),
    created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("cloud_broker_deliveries_instance_expires_idx").on(t.instance_id, t.expires_at)],
);
