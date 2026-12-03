import {
  AI_MODEL_ROLES,
  type AiConnectionKind,
  type AiConnectionTestResult,
  type AiModelRole,
} from "@shared/llm-providers.ts";
import { sql } from "drizzle-orm";
import {
  bigint,
  bigserial,
  boolean,
  check,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { RecordedConnectionCost } from "../../llm/index.ts";
import { tenantId, timestamps } from "./_common.ts";
import { executions } from "./executions.ts";
import { tenants } from "./identity.ts";
import { runtimeSecretVersions } from "./runtime_config.ts";

export const llmConnections = pgTable(
  "llm_connections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenant_id: tenantId().references(() => tenants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    kind: text("kind").$type<AiConnectionKind>().notNull(),
    base_url: text("base_url"),
    preset_id: text("preset_id"),
    region: text("region"),
    secret_name: text("secret_name"),
    secret_version: integer("secret_version"),
    transport: jsonb("transport")
      .$type<{
        proxy_url?: string;
        ca_secret?: { name: string; version: number };
        client_cert_secret?: { name: string; version: number };
        client_key_secret?: { name: string; version: number };
      }>()
      .notNull()
      .default({}),
    last_test_at: timestamp("last_test_at", { withTimezone: true }),
    last_test_result: jsonb("last_test_result").$type<AiConnectionTestResult>(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("llm_connections_tenant_name_uq").on(t.tenant_id, sql`lower(${t.name})`),
    uniqueIndex("llm_connections_tenant_id_uq").on(t.tenant_id, t.id),
    foreignKey({
      columns: [t.secret_name, t.secret_version],
      foreignColumns: [runtimeSecretVersions.name, runtimeSecretVersions.version],
      name: "llm_connections_secret_fk",
    }).onDelete("set null"),
    check(
      "llm_connections_secret_owner_check",
      sql`(${t.secret_name} IS NULL AND ${t.secret_version} IS NULL) OR
          (${t.secret_version} IS NOT NULL AND ${t.secret_name} IS NOT NULL AND
           (${t.secret_name} = 'tenants.' || ${t.tenant_id}::text || '.settings.llm.connections.' || ${t.id}::text || '.api_key'
             OR ${t.secret_name} = 'tenants.' || ${t.tenant_id}::text || '.settings.llm.api_key'))`,
    ),
  ],
);

export const llmRoleRoutes = pgTable(
  "llm_role_routes",
  {
    tenant_id: tenantId().references(() => tenants.id, { onDelete: "cascade" }),
    role: text("role").$type<AiModelRole>().notNull(),
    position: integer("position").notNull(),
    connection_id: uuid("connection_id").notNull(),
    model: text("model").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenant_id, t.role, t.position] }),
    uniqueIndex("llm_role_routes_target_uq").on(t.tenant_id, t.role, t.connection_id, t.model),
    foreignKey({
      columns: [t.tenant_id, t.connection_id],
      foreignColumns: [llmConnections.tenant_id, llmConnections.id],
      name: "llm_role_routes_connection_fk",
    }),
    check(
      "llm_role_routes_role_check",
      sql`${t.role} IN (${sql.raw(AI_MODEL_ROLES.map((role) => `'${role}'`).join(", "))})`,
    ),
    check("llm_role_routes_position_check", sql`${t.position} BETWEEN 0 AND 2`),
    check("llm_role_routes_model_check", sql`length(trim(${t.model})) BETWEEN 1 AND 200`),
  ],
);

export const vendorRecipeOverrides = pgTable(
  "vendor_recipe_overrides",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenant_id: tenantId().references(() => tenants.id, { onDelete: "cascade" }),
    client: text("client").notNull(),
    override: jsonb("override").$type<Record<string, unknown>>().notNull(),
    ...timestamps,
  },
  (t) => [uniqueIndex("vendor_recipe_overrides_tenant_client_uq").on(t.tenant_id, t.client)],
);

export const llmUsage = pgTable(
  "llm_usage",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    tenant_id: tenantId().references(() => tenants.id, { onDelete: "cascade" }),
    flow: text("flow").notNull(),
    model: text("model").notNull(),
    connection_id: uuid("connection_id"),
    connection_cost: jsonb("connection_cost").$type<RecordedConnectionCost>(),
    region: text("region"),
    prompt_tokens: integer("prompt_tokens").notNull().default(0),
    completion_tokens: integer("completion_tokens").notNull().default(0),
    total_tokens: integer("total_tokens").notNull().default(0),
    cache_read_tokens: integer("cache_read_tokens").notNull().default(0),
    cache_creation_tokens: integer("cache_creation_tokens").notNull().default(0),
    cache_reported: boolean("cache_reported"),
    latency_ms: integer("latency_ms").notNull().default(0),
    audio_seconds: doublePrecision("audio_seconds").notNull().default(0),
    result: text("result").notNull(),
    error: text("error"),
    user_id: uuid("user_id"),
    actor_type: text("actor_type").notNull().default("system"),
    created_at: timestamps.created_at,
    month_bucket: bigint("month_bucket", { mode: "number" }).notNull(),
    execution_id: uuid("execution_id").references(() => executions.id, {
      onDelete: "set null",
    }),
    conversation_id: uuid("conversation_id"),
    client_request_id: text("client_request_id"),
    reservation: text("reservation").$type<
      "reserved" | "settled" | "released" | "reconciliation_required"
    >(),
    lease_until: timestamp("lease_until", { withTimezone: true }),
    transcript: text("transcript"),
  },
  (t) => [
    index("llm_usage_tenant_created_idx").on(t.tenant_id, t.created_at),
    index("llm_usage_tenant_month_idx").on(t.tenant_id, t.month_bucket),
    index("llm_usage_execution_idx").on(t.tenant_id, t.execution_id),
    index("llm_usage_conversation_idx").on(t.tenant_id, t.conversation_id),
    index("llm_usage_tenant_user_month_idx").on(t.tenant_id, t.user_id, t.month_bucket),
    index("llm_usage_tenant_user_created_idx").on(t.tenant_id, t.user_id, t.created_at),
    uniqueIndex("llm_usage_tenant_flow_request_uq")
      .on(t.tenant_id, t.flow, t.client_request_id)
      .where(sql`${t.client_request_id} IS NOT NULL`),
    index("llm_usage_reserved_lease_idx")
      .on(t.lease_until)
      .where(sql`${t.reservation} = 'reserved'`),
    check(
      "llm_usage_reservation_check",
      sql`${t.reservation} IS NULL OR (${t.reservation} IN ('reserved', 'settled', 'released', 'reconciliation_required') AND ${t.client_request_id} IS NOT NULL AND (${t.reservation} = 'reserved') = (${t.lease_until} IS NOT NULL))`,
    ),
  ],
);

export const userLlmSettings = pgTable(
  "user_llm_settings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenant_id: tenantId().references(() => tenants.id, { onDelete: "cascade" }),
    user_id: uuid("user_id").notNull(),
    ...timestamps,
  },
  (t) => [uniqueIndex("user_llm_settings_tenant_user_uq").on(t.tenant_id, t.user_id)],
);
