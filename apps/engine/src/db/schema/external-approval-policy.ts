import { sql } from "drizzle-orm";
import { check, integer, jsonb, pgTable, timestamp, uuid } from "drizzle-orm/pg-core";
import type { DriverName } from "../../connectors/index.ts";
import { tenants } from "./identity.ts";

export interface ExternalApprovalRule {
  class?: "egress" | undefined;
  area: DriverName | "workspace";
  connector_id: string | null;
  operation: string | null;
  mode: "ask" | "allow";
}

export const externalApprovalPolicies = pgTable(
  "external_approval_policies",
  {
    tenant_id: uuid("tenant_id")
      .primaryKey()
      .references(() => tenants.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull().default(0),
    legacy_before: timestamp("legacy_before", { withTimezone: true }),
    rules: jsonb("rules").$type<ExternalApprovalRule[]>().notNull().default([]),
    adopted: uuid("adopted").array().notNull().default([]),
  },
  (table) => [
    check(
      "external_approval_policy_size",
      sql`jsonb_typeof(${table.rules})='array' AND jsonb_array_length(${table.rules})<=4096 AND cardinality(${table.adopted})<=65536`,
    ),
  ],
);
