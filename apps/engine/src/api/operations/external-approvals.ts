import { z } from "@hono/zod-openapi";
import { AuditAction, auditAwait } from "../../audit/index.ts";
import { DriverEnum } from "../../connectors/index.ts";
import { type Executor, type ExternalApprovalRule, withTenantScope } from "../../db/index.ts";
import {
  connectorBaseUrls,
  externalPolicyView,
  httpOperation,
  lockApprovalWorkspace,
  readExternalPolicy,
  sameAction,
  saveExternalPolicy,
} from "../../identity/index.ts";
import { requireBrowserSession } from "./browser-session.ts";
import { defineOperation, isRejection, reject } from "./index.ts";

const validMcpOperation = (operation: string) =>
  /^[\w.-]{1,128}$/.test(operation) ||
  [
    "resources/list",
    "resources/templates/list",
    "resources/read",
    "prompts/list",
    "prompts/get",
  ].includes(operation);
const RELATIVE_HTTP_OPERATION = /^(GET|HEAD|POST|PUT|PATCH|DELETE) (\/\S*)$/;

async function withConnectorUrls<R extends z.infer<typeof rule>>(
  db: Executor,
  tenant: string,
  rules: readonly R[],
): Promise<R[]> {
  const ids = [
    ...new Set(
      rules.flatMap((r) =>
        r.area === "http" &&
        r.connector_id &&
        r.operation &&
        RELATIVE_HTTP_OPERATION.test(r.operation)
          ? [r.connector_id]
          : [],
      ),
    ),
  ];
  if (ids.length === 0) return [...rules];
  const bases = await connectorBaseUrls(db, tenant, ids);
  return rules.map((r) => {
    const relative = r.operation ? RELATIVE_HTTP_OPERATION.exec(r.operation) : null;
    const base = r.connector_id ? bases.get(r.connector_id) : undefined;
    if (r.area !== "http" || !relative || !base) return r;
    const operation = httpOperation(base, relative[1]!, relative[2]!);
    return operation ? { ...r, operation } : r;
  });
}
const path = "/v1/workspace/approval-rules";
const tags = ["settings"];
const rule = z.object({
  area: z.enum(["workspace", ...DriverEnum.options] as const),
  connector_id: z.string().uuid().nullable(),
  operation: z.string().min(1).max(2048).nullable(),
  mode: z.enum(["ask", "allow"]),
  full_content: z.boolean().optional(),
});
const output = z
  .object({
    tenant_id: z.string().uuid(),
    revision: z.number().int(),
    rules: z.array(rule),
    areas: z.array(DriverEnum),
    catalog: z.array(
      z.object({
        id: z.string().uuid(),
        name: z.string(),
        area: z.string(),
        origin: z.string().nullable(),
        environment: z.enum(["dev", "prod"]),
        operations: z.array(z.string()),
      }),
    ),
    legacy: z.array(z.object({ id: z.string().uuid(), name: z.string(), kind: z.string() })),
    uses: z.record(z.string(), z.number().int().nonnegative()),
  })
  .openapi("WorkspaceExternalApprovals");
const update = z.object({
  expected_tenant_id: z.string().uuid(),
  revision: z.number().int().nonnegative(),
  rules: z.array(rule).max(4096),
  adopt: z.array(z.string().uuid()).max(4096),
});
type View = z.infer<typeof output>;
export const getExternalApprovals = defineOperation<null, View>({
  id: "workspace.external_approvals.get",
  permission: "rbac:write",
  effect: "read",
  handler: async (scope) => {
    if (!scope.principal) return reject.unauthorized();
    const person = requireBrowserSession(
      scope.principal,
      "Workspace approvals require an administrator session",
    );
    if (isRejection(person)) return person;
    if (!person.roles.includes("admin") || person.tenant_id !== scope.tenant_id)
      return reject.status(403, "forbidden", "Tenant administrator required");
    return externalPolicyView(scope.db, scope.tenant_id);
  },
  http: {
    method: "get",
    path,
    tags,
    response: output,
    errors: { 403: "Administrator required" },
    toInput: () => null,
    toBody: (v) => v,
  },
});
export const putExternalApprovals = defineOperation<z.infer<typeof update>, View>({
  id: "workspace.external_approvals.put",
  permission: "rbac:write",
  effect: "write",
  audit: AuditAction.WORKSPACE_EXTERNAL_APPROVALS_CHANGED,
  async handler(scope, input) {
    if (!scope.principal) return reject.unauthorized();
    const person = requireBrowserSession(
      scope.principal,
      "Workspace approvals require an administrator session",
    );
    if (isRejection(person)) return person;
    if (!person.roles.includes("admin") || person.tenant_id !== scope.tenant_id)
      return reject.status(403, "forbidden", "Tenant administrator required");
    const tenant = scope.tenant_id;
    if (input.expected_tenant_id !== tenant)
      return reject.conflict("The active workspace changed. Reload before saving.");
    return withTenantScope(scope.db, tenant, async (tx) => {
      await lockApprovalWorkspace(tx, tenant);
      const current = await readExternalPolicy(tx, tenant);
      if (current.revision !== input.revision)
        return reject.conflict("Workspace approvals changed. Reload before saving.");
      const view = await externalPolicyView(tx, tenant);
      const rules = (await withConnectorUrls(tx, tenant, input.rules)).map(
        ({ full_content, ...r }): ExternalApprovalRule =>
          full_content ? { ...r, full_content: true } : r,
      );
      for (const [i, r] of rules.entries()) {
        if (rules.slice(0, i).some((other) => sameAction(other, r)))
          return reject.unprocessable("Duplicate approval rule");
        if (r.full_content && r.mode !== "allow")
          return reject.unprocessable("Full content needs an allow rule");
        const connector = view.catalog.find((c) => c.id === r.connector_id && c.area === r.area);
        if ((r.connector_id && !connector) || (r.operation && !connector))
          return reject.unprocessable("Unknown approval target");
        if (r.operation && r.area === "http") {
          const match = /^(GET|HEAD|POST|PUT|PATCH|DELETE) (https?:\/\/\S+)$/.exec(r.operation);
          if (
            !match ||
            !connector?.origin ||
            httpOperation(connector.origin, match[1]!, match[2]!) !== r.operation
          )
            return reject.unprocessable(
              "Use an exact HTTP method and URL on the connector origin.",
            );
        }
        if (
          r.operation &&
          r.area !== "mcp" &&
          r.area !== "http" &&
          !connector?.operations.includes(r.operation)
        )
          return reject.unprocessable("Unknown driver operation");
        if (r.operation && r.area === "mcp" && !validMcpOperation(r.operation))
          return reject.unprocessable("Invalid MCP tool");
      }
      if (input.adopt.some((id) => !view.legacy.some((r) => r.id === id)))
        return reject.unprocessable("Unknown existing resource");
      const values = {
        legacy_before: current.legacy_before,
        revision: current.revision + 1,
        rules,
        adopted: [...new Set([...current.adopted, ...input.adopt])],
      };
      if (values.adopted.length > 65536)
        return reject.unprocessable("Too many existing resources selected");
      await saveExternalPolicy(tx, tenant, values);
      await auditAwait(
        {
          tenant_id: tenant,
          actor_id: person.id,
          actor_type: "user",
          action: AuditAction.WORKSPACE_EXTERNAL_APPROVALS_CHANGED,
          resource_type: "tenant",
          resource_id: tenant,
          result: "success",
          before: { revision: current.revision, rules: current.rules },
          after: { revision: values.revision, rules: values.rules, adopted: input.adopt },
        },
        tx,
      );
      return externalPolicyView(tx, tenant);
    });
  },
  http: {
    method: "put",
    path,
    tags,
    body: update,
    response: output,
    errors: { 403: "Administrator required", 409: "Stale revision", 422: "Unknown target" },
    toInput: ({ json }) => json as z.infer<typeof update>,
    toBody: (v) => v,
  },
});
