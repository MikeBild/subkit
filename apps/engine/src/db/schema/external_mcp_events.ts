import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { tenantId, timestamps } from "./_common.ts";
import { connectors } from "./connectors.ts";
import { tenants } from "./identity.ts";
import { workflows } from "./workflows.ts";

export const externalMcpEventBindings = pgTable(
  "external_mcp_event_bindings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenant_id: tenantId().references(() => tenants.id, { onDelete: "cascade" }),
    connector_id: uuid("connector_id")
      .notNull()
      .references(() => connectors.id, { onDelete: "cascade" }),
    workflow_id: uuid("workflow_id")
      .notNull()
      .references(() => workflows.id, { onDelete: "cascade" }),
    event_name: text("event_name").notNull(),
    arguments: jsonb("arguments").notNull(),
    cursor: text("cursor"),
    next_poll_at: timestamp("next_poll_at", { withTimezone: true }),
    poll_interval_ms: integer("poll_interval_ms").notNull().default(30_000),
    lease_token: uuid("lease_token"),
    lease_until: timestamp("lease_until", { withTimezone: true }),
    actor_id: uuid("actor_id").notNull(),
    actor_type: text("actor_type").notNull(),
    active: text("active").notNull().default("true"),
    ...timestamps,
  },
  (t) => [
    check("external_mcp_event_bindings_name_check", sql`char_length(${t.event_name}) <= 200`),
    check(
      "external_mcp_event_bindings_arguments_check",
      sql`octet_length(${t.arguments}::text) <= 65536`,
    ),
    check(
      "external_mcp_event_bindings_actor_type_check",
      sql`${t.actor_type} IN ('user','system_account')`,
    ),
    index("external_mcp_event_bindings_due_idx").on(t.next_poll_at),
    index("external_mcp_event_bindings_tenant_idx").on(t.tenant_id, t.connector_id),
  ],
);
export const externalMcpEventSeen = pgTable(
  "external_mcp_event_seen",
  {
    tenant_id: tenantId().references(() => tenants.id, { onDelete: "cascade" }),
    binding_id: uuid("binding_id")
      .notNull()
      .references(() => externalMcpEventBindings.id, { onDelete: "cascade" }),
    event_id: text("event_id").notNull(),
    seen_at: timestamp("seen_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenant_id, t.binding_id, t.event_id] }),
    index("external_mcp_event_seen_retention_idx").on(t.seen_at),
  ],
);
