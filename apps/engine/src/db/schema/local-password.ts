import { pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { tenantId, timestamps } from "./_common.ts";
import { tenants, users } from "./identity.ts";

export const localPasswordCredentials = pgTable(
  "local_password_credentials",
  {
    tenant_id: tenantId().references(() => tenants.id, { onDelete: "cascade" }),
    user_id: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    password_hash: text("password_hash").notNull(),
    password_changed_at: timestamp("password_changed_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.tenant_id, t.user_id] })],
);
