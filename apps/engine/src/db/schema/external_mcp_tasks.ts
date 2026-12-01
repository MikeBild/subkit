import {
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { tenantId, timestamps } from "./_common.ts";
import { connectors } from "./connectors.ts";
import { executions } from "./executions.ts";
import { tenants } from "./identity.ts";

export const externalMcpTasks = pgTable(
  "external_mcp_tasks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenant_id: tenantId().references(() => tenants.id, { onDelete: "cascade" }),
    connector_id: uuid("connector_id")
      .notNull()
      .references(() => connectors.id, { onDelete: "cascade" }),
    execution_id: uuid("execution_id")
      .notNull()
      .references(() => executions.id, { onDelete: "cascade" }),
    actor_id: uuid("actor_id"),
    step_key: text("step_key").notNull(),
    remote_task_id: text("remote_task_id").notNull(),
    status: text("status").notNull(),
    input_requests: jsonb("input_requests"),
    result: jsonb("result"),
    error: jsonb("error"),
    poll_interval_ms: integer("poll_interval_ms"),
    next_poll_at: timestamp("next_poll_at", { withTimezone: true }),
    cancelled_at: timestamp("cancelled_at", { withTimezone: true }),
    lease_token: uuid("lease_token"),
    lease_until: timestamp("lease_until", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index("external_mcp_tasks_due_idx").on(t.next_poll_at),
    uniqueIndex("external_mcp_tasks_execution_step_uidx").on(
      t.tenant_id,
      t.execution_id,
      t.step_key,
    ),
    index("external_mcp_tasks_connector_remote_idx").on(
      t.tenant_id,
      t.connector_id,
      t.remote_task_id,
    ),
  ],
);
