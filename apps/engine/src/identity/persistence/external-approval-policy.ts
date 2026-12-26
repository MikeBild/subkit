import { DEVICE_COMMAND_KINDS } from "@shared/device/protocol.ts";
import { inferGraphqlOperation } from "@shared/side-effects.ts";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { AuditAction } from "../../audit/index.ts";
import type { ResolvedPrincipal } from "../../auth/index.ts";
import { DriverEnum, findConnectorRowBySlug, resolveUrl } from "../../connectors/index.ts";
import type { Executor, ScopedTx } from "../../db/index.ts";
import {
  auditLog,
  connectorEndpointSchemas,
  connectors,
  type ExternalApprovalRule,
  externalApprovalPolicies,
  fileLinks,
  schemaVersions,
  tasks,
  tenants,
  withTenantScope,
  workflows,
} from "../../db/index.ts";
import { emitResourceChange } from "../../pubsub/resource-changes.ts";
import { askBeforeWritingFor } from "../ask-before-writing.ts";
import { approvalRuleId, type DeclaredEffect, governingRule } from "../core/approval-rule-match.ts";
import type { RuleParticipation } from "../core/effective-approval.ts";
import { RULE_DECISION_WINDOW_DAYS, ruleDecisionCounts } from "../core/rule-decisions.ts";

type Participation = { id: string; created_at: Date };
type Policy = Pick<
  typeof externalApprovalPolicies.$inferSelect,
  "rules" | "legacy_before" | "adopted"
>;
export type Action = Omit<ExternalApprovalRule, "mode">;
export function sameAction(a: Action, b: Action): boolean {
  return (
    a.class === b.class &&
    a.area === b.area &&
    a.connector_id === b.connector_id &&
    a.operation === b.operation
  );
}
export function participates(policy: Policy, resource: Participation): boolean {
  return (
    !policy.legacy_before ||
    resource.created_at > policy.legacy_before ||
    policy.adopted.includes(resource.id)
  );
}
export function connectorParticipation(
  policy: Policy & { revision: number },
  connector: Participation,
): RuleParticipation {
  return policy.revision > 0 && !participates(policy, connector) ? "not_adopted" : "governed";
}
export function effectiveRule(rules: readonly ExternalApprovalRule[], action: Action) {
  return governingRule(rules, action)?.mode ?? null;
}
export function httpOperation(base: string | null, method: string, path: string) {
  try {
    const url = resolveUrl(base, path);
    if (
      !base ||
      url.origin !== new URL(base).origin ||
      !["https:", "http:"].includes(url.protocol) ||
      url.username ||
      url.password
    )
      return null;
    return `${method.toUpperCase()} ${url.origin}${url.pathname}`;
  } catch {
    return null;
  }
}
export async function readExternalPolicy(db: Executor, tenant: string) {
  return withTenantScope(db, tenant, async (tx) => {
    const [row] = await tx
      .select({ policy: externalApprovalPolicies, at: sql<Date>`clock_timestamp()` })
      .from(tenants)
      .leftJoin(externalApprovalPolicies, eq(externalApprovalPolicies.tenant_id, tenants.id))
      .where(eq(tenants.id, tenant));
    if (!row) throw new Error("Approval workspace unavailable.");
    return row.policy ?? { revision: 0, rules: [], adopted: [], legacy_before: new Date(row.at) };
  });
}
export interface ExternalCall {
  class?: "egress" | undefined;
  source?: "workflow";
  connector_id: string | null;
  method?: string;
  path?: string;
  mcp_tool?: string;
  driver_operation?: string;
  device_area?: "local_files" | "local_browser" | "local_computer";
  write?: boolean;
  workflow_id?: string | null;
  task_id?: string | null;
}
export function driverOperations(driver: string): readonly string[] {
  switch (driver) {
    case "graphql":
      return ["query", "mutation", "subscription"];
    case "postgres":
      return ["read", "write"];
    case "s3":
      return ["GET", "HEAD", "LIST", "PUT", "DELETE"];
    case "sftp":
      return ["LIST", "GET", "PUT", "DELETE"];
    default:
      return driver.startsWith("local_")
        ? DEVICE_COMMAND_KINDS.filter((kind) => kind.startsWith(`${driver.slice(6)}.`))
        : [];
  }
}

export function graphqlApprovalOperation(body: unknown) {
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      return "mutation";
    }
  }
  const query = (body as { query?: unknown } | null)?.query;
  return typeof query === "string" ? (inferGraphqlOperation(query) ?? "mutation") : "mutation";
}

type ExternalPolicy = Awaited<ReturnType<typeof readExternalPolicy>>;

export async function resolveExternalPolicy(db: Executor, tenant: string, call: ExternalCall) {
  const policy = await readExternalPolicy(db, tenant);
  const inWorkflow = call.source === "workflow" || !!call.workflow_id;
  const direct = !inWorkflow && !call.task_id && !call.device_area;
  if (!policy.rules.length && !direct && call.class !== "egress") return null;
  const described = await describeExternalCall(db, tenant, call, policy);
  if (!described) return null;
  const { effect, base, operation } = described;
  const { area, write } = effect;
  const implicitAsk = call.class === "egress" || (write && direct);
  const governing = governingRule(policy.rules, effect);
  const mode = governing?.mode ?? (implicitAsk ? "ask" : null);
  return mode
    ? {
        class: call.class,
        mode,
        scope: governing?.operation
          ? ("action" as const)
          : governing?.connector_id
            ? ("connector" as const)
            : governing && governing.area !== "workspace"
              ? ("driver" as const)
              : ("workspace" as const),
        reason: governing ? ("workspace_external_rule" as const) : ("write_gate" as const),
        ...(governing ? { rule_id: approvalRuleId(governing) } : {}),
        area,
        write,
        revision: policy.revision,
        operation,
        connector_id: call.connector_id,
        task_id: call.task_id ?? null,
        workflow_id: call.workflow_id ?? null,
        base,
      }
    : null;
}

const FILE_REFERENCE = /^(?:fid_)?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export async function resolveFileEgress(db: Executor, tenant: string, file: unknown) {
  const id = typeof file === "string" ? FILE_REFERENCE.exec(file)?.[1] : undefined;
  const [origin] = id
    ? await db
        .select({ connector_id: fileLinks.resource_id })
        .from(fileLinks)
        .where(
          and(
            eq(fileLinks.tenant_id, tenant),
            eq(fileLinks.file_id, id),
            eq(fileLinks.resource_type, "connector"),
            eq(fileLinks.role, "call_output"),
          ),
        )
        .orderBy(asc(fileLinks.created_at))
        .limit(1)
    : [];
  const connectorRule = origin
    ? await resolveExternalPolicy(db, tenant, {
        class: "egress",
        connector_id: origin.connector_id,
        method: "GET",
        path: "/",
      })
    : null;
  if (connectorRule) return connectorRule;
  const policy = await readExternalPolicy(db, tenant);
  const governing = governingRule(policy.rules, {
    class: "egress",
    area: "workspace",
    connector_id: null,
    operation: null,
  });
  return {
    class: "egress" as const,
    mode: governing?.mode ?? ("ask" as const),
    scope: "workspace" as const,
    reason: governing ? ("workspace_external_rule" as const) : ("write_gate" as const),
    ...(governing ? { rule_id: approvalRuleId(governing) } : {}),
    area: "http" as const,
    write: false,
    revision: policy.revision,
    operation: "read_file",
    connector_id: null,
    task_id: null,
    workflow_id: null,
    base: null,
  };
}

export async function describeExternalCall(
  db: Executor,
  tenant: string,
  call: ExternalCall,
  given?: ExternalPolicy,
): Promise<{ effect: DeclaredEffect; operation: string; base: string | null } | null> {
  const policy = given ?? (await readExternalPolicy(db, tenant));
  const inWorkflow = call.source === "workflow" || !!call.workflow_id;
  const [connector] = call.connector_id
    ? await db
        .select({
          id: connectors.id,
          created_at: connectors.created_at,
          driver: connectors.driver,
          base: connectors.base_url,
        })
        .from(connectors)
        .where(
          and(
            eq(connectors.tenant_id, tenant),
            eq(connectors.id, call.connector_id),
            isNull(connectors.deleted_at),
          ),
        )
    : [];
  if (
    call.connector_id
      ? !connector ||
        (call.class !== "egress" && connectorParticipation(policy, connector) === "not_adopted")
      : !call.device_area && (!inWorkflow || !call.path)
  )
    return null;
  if (call.workflow_id || call.task_id) {
    for (const [table, id] of [
      [workflows, call.workflow_id],
      [tasks, call.task_id],
    ] as const) {
      if (!id) continue;
      const [resource] = await db
        .select({ id: table.id, created_at: table.created_at })
        .from(table)
        .where(and(eq(table.tenant_id, tenant), eq(table.id, id)));
      if (!resource || !participates(policy, resource)) return null;
    }
  }
  const parsed = DriverEnum.safeParse(connector?.driver ?? call.device_area ?? "http");
  if (!parsed.success) return null;
  const area = parsed.data;
  const operation =
    area === "mcp"
      ? call.mcp_tool
      : area !== "http"
        ? area === "s3" || area === "sftp"
          ? (call.method ?? "GET")
          : (call.driver_operation ?? "request")
        : httpOperation(
            connector ? connector.base : (call.path ?? null),
            call.method ?? "GET",
            call.path ?? "/",
          );
  if (!operation) return null;
  const write =
    area === "graphql"
      ? operation !== "query"
      : area === "postgres"
        ? operation !== "read"
        : area === "mcp" || (call.write ?? !["GET", "HEAD", "LIST"].includes(call.method ?? "GET"));
  return {
    effect: { class: call.class, area, connector_id: call.connector_id, operation, write },
    operation,
    base: connector?.base ?? null,
  };
}
export async function readConnectorParticipation(
  db: Executor,
  tenant: string,
  policy: ExternalPolicy,
  connectorId: string,
): Promise<RuleParticipation | null> {
  const [connector] = await db
    .select({ id: connectors.id, created_at: connectors.created_at })
    .from(connectors)
    .where(
      and(
        eq(connectors.tenant_id, tenant),
        eq(connectors.id, connectorId),
        isNull(connectors.deleted_at),
      ),
    );
  return connector ? connectorParticipation(policy, connector) : null;
}
export async function connectorBaseUrls(
  db: Executor,
  tenant: string,
  ids: readonly string[],
): Promise<Map<string, string | null>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ id: connectors.id, base: connectors.base_url })
    .from(connectors)
    .where(
      and(
        eq(connectors.tenant_id, tenant),
        inArray(connectors.id, [...ids]),
        isNull(connectors.deleted_at),
      ),
    );
  return new Map(rows.map((row) => [row.id, row.base]));
}
export async function externalPolicyView(db: Executor, tenant: string) {
  const policy = await readExternalPolicy(db, tenant);
  const rows = await db
    .select({
      id: connectors.id,
      name: connectors.display_name,
      area: connectors.driver,
      env: connectors.environment,
      base: connectors.base_url,
      created_at: connectors.created_at,
    })
    .from(connectors)
    .where(and(eq(connectors.tenant_id, tenant), isNull(connectors.deleted_at)))
    .orderBy(connectors.display_name);
  const endpoints = await db
    .select({
      id: connectorEndpointSchemas.connector_id,
      method: connectorEndpointSchemas.method,
      path: connectorEndpointSchemas.path,
    })
    .from(connectorEndpointSchemas)
    .where(eq(connectorEndpointSchemas.tenant_id, tenant));
  const observed = await db
    .selectDistinct({ id: schemaVersions.connector_id, operation: schemaVersions.endpoint_key })
    .from(schemaVersions)
    .where(eq(schemaVersions.tenant_id, tenant));
  const catalog = rows
    .filter((row) => DriverEnum.safeParse(row.area).success)
    .map((row) => ({
      id: row.id,
      name: row.name,
      area: row.area,
      origin: row.base && URL.canParse(row.base) ? new URL(row.base).origin : null,
      environment: row.env,
      operations: [
        ...new Set(
          [
            ...driverOperations(row.area),
            ...endpoints
              .filter((ep) => ep.id === row.id)
              .map((ep) => httpOperation(row.base, ep.method, ep.path)),
            ...observed
              .filter((e) => e.id === row.id)
              .map((e) => {
                const match = /^(GET|HEAD|POST|PUT|PATCH|DELETE) (.+)$/.exec(e.operation);
                return match ? httpOperation(row.base, match[1]!, match[2]!) : null;
              }),
            ...policy.rules.filter((r) => r.connector_id === row.id).map((r) => r.operation),
          ].filter((op): op is string => !!op),
        ),
      ].sort(),
    }));
  const legacy: { id: string; name: string; kind: string }[] = [];
  for (const row of rows)
    if (!participates(policy, row)) legacy.push({ id: row.id, name: row.name, kind: "connector" });
  for (const [table, kind] of [
    [workflows, "workflow"],
    [tasks, "task"],
  ] as const) {
    const items = await db
      .select({ id: table.id, name: table.name, created_at: table.created_at })
      .from(table)
      .where(eq(table.tenant_id, tenant));
    for (const row of items)
      if (!participates(policy, row)) legacy.push({ id: row.id, name: row.name, kind });
  }
  const usage = await db.execute<{ id: string; uses: number }>(
    sql`SELECT rule_id AS id, count(*)::int AS uses FROM ${auditLog}, jsonb_array_elements_text(CASE WHEN jsonb_typeof(${auditLog.metadata}->'rule_ids') = 'array' THEN ${auditLog.metadata}->'rule_ids' ELSE '[]'::jsonb END) AS rule_id WHERE ${auditLog.tenant_id} = ${tenant} AND ${auditLog.action} = ${AuditAction.WORKSPACE_EXTERNAL_APPROVAL_USED} GROUP BY rule_id`,
  );
  const decided = await db.execute<{ rule_id: string; outcome: string; count: number }>(
    sql`SELECT ${auditLog.metadata}->>'rule_id' AS rule_id, ${auditLog.metadata}->>'outcome' AS outcome, count(*)::int AS count FROM ${auditLog} WHERE ${auditLog.tenant_id} = ${tenant} AND ${auditLog.action} = ${AuditAction.WORKSPACE_APPROVAL_RULE_DECIDED} AND ${auditLog.ts} >= now() - make_interval(days => ${RULE_DECISION_WINDOW_DAYS}) AND ${auditLog.metadata}->>'rule_id' IS NOT NULL GROUP BY 1, 2`,
  );
  return {
    areas: DriverEnum.options,
    tenant_id: tenant,
    revision: policy.revision,
    uses: Object.fromEntries(usage.rows.map((row) => [row.id, Number(row.uses)])),
    decisions: ruleDecisionCounts(
      decided.rows.map((row) => ({ ...row, count: Number(row.count) })),
    ),
    rules: policy.rules.filter(
      (r) => !r.connector_id || catalog.some((c) => c.id === r.connector_id),
    ),
    catalog,
    legacy,
  };
}

export async function connectorToolCall(
  db: Executor,
  tenant: string,
  tool: string,
  args: Record<string, unknown>,
  workflowId?: string | null,
  taskId?: string | null,
): Promise<ExternalCall | null> {
  if (tool === "probe_connector" && typeof args.connector_slug === "string") {
    const env = args.environment;
    if (env !== undefined && env !== "dev" && env !== "prod") return null;
    const connector = await findConnectorRowBySlug(db, tenant, args.connector_slug, env ?? null);
    if (connector?.driver !== "http") return null;
    return {
      connector_id: connector.id,
      method: typeof args.method === "string" ? args.method : "GET",
      path: typeof args.path === "string" ? args.path : "/",
      workflow_id: workflowId ?? null,
      task_id: taskId ?? null,
    };
  }
  if (
    tool !== "call_connector" ||
    typeof args.connector_id !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(args.connector_id)
  )
    return null;
  return {
    driver_operation:
      args.sql !== undefined
        ? args.allow_writes
          ? "write"
          : "read"
        : graphqlApprovalOperation(args.body),
    connector_id: args.connector_id,
    method: typeof args.method === "string" ? args.method : "GET",
    path: typeof args.path === "string" ? args.path : "/",
    workflow_id: workflowId ?? null,
    task_id: taskId ?? null,
  };
}

export type ExternalReceipt = NonNullable<Awaited<ReturnType<typeof resolveExternalPolicy>>>;
export async function verifyExternalReceipt(
  db: Executor,
  tenant: string,
  call: ExternalCall,
  receipt: ExternalReceipt,
) {
  const current = await resolveExternalPolicy(db, tenant, {
    ...call,
    task_id: receipt.task_id,
    workflow_id: receipt.workflow_id,
  });
  if (
    current?.mode !== "allow" ||
    current.class !== receipt.class ||
    current.area !== receipt.area ||
    current.revision !== receipt.revision ||
    current.base !== receipt.base ||
    current.operation !== receipt.operation ||
    current.connector_id !== receipt.connector_id
  )
    throw new Error("Workspace approval changed. Request a fresh decision.");
  return { redirect: "manual" as const };
}

export type WorkflowRequestApproval = "ask_rule" | "ask_first" | null;

export async function workflowRequestApproval(
  db: Executor,
  tenant: string,
  call: ExternalCall,
  principal?: ResolvedPrincipal | null,
): Promise<WorkflowRequestApproval> {
  const task_id =
    principal?.auth_source?.kind === "task_run"
      ? principal.auth_source.task_id
      : (call.task_id ?? null);
  const rule = await resolveExternalPolicy(db, tenant, { ...call, task_id, source: "workflow" });
  if (!rule) return null;
  if (rule.mode === "ask") return "ask_rule";
  if (!rule.write) return null;
  return (await askBeforeWritingFor(db, { tenant_id: tenant, principal }, false))
    ? "ask_first"
    : null;
}

export async function workflowRequestNeedsApproval(
  db: Executor,
  tenant: string,
  call: ExternalCall,
  principal?: ResolvedPrincipal | null,
) {
  return (await workflowRequestApproval(db, tenant, call, principal)) !== null;
}

export async function lockApprovalWorkspace(db: Executor, tenant: string) {
  await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, tenant)).for("update");
}
export async function saveExternalPolicy(
  db: ScopedTx,
  tenant: string,
  values: Policy & { revision: number },
) {
  await db
    .insert(externalApprovalPolicies)
    .values({ tenant_id: tenant, ...values })
    .onConflictDoUpdate({ target: externalApprovalPolicies.tenant_id, set: values });
  await emitResourceChange(db, { tenant_id: tenant, type: "approval_rules.changed", ids: {} });
}
