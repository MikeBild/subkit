import { z } from "@hono/zod-openapi";
import { AuditAction } from "../../audit/index.ts";
import {
  createEventBinding,
  deleteEventBinding,
  findEventBindingTargets,
  listEventBindings,
} from "../../mcp/index.ts";
import { can } from "../../rbac/index.ts";
import { defineOperation, reject } from "./index.ts";

const BindingInput = z.object({
  connector_id: z.string().uuid(),
  workflow_id: z.string().uuid(),
  event_name: z.string().min(1).max(200),
  arguments: z.record(z.string(), z.unknown()).default({}),
});
const Binding = z.object({
  id: z.string().uuid(),
  connector_id: z.string().uuid(),
  workflow_id: z.string().uuid(),
  event_name: z.string(),
  arguments: z.record(z.string(), z.unknown()),
  cursor: z.string().nullable(),
  active: z.string(),
  created_at: z.coerce.date(),
  updated_at: z.coerce.date(),
});

export const createExternalMcpEventBindingOperation = defineOperation<
  typeof BindingInput._output,
  unknown
>({
  id: "external_mcp_event.create",
  summary: "Subscribe an MCP event to a workflow",
  permission: "workflow:run",
  effect: "write",
  audit: AuditAction.MCP_EVENT_BINDING_CREATED,
  async handler(scope, input) {
    const principal = scope.principal;
    if (!principal) return reject.unauthorized();
    if (principal.kind !== "user" && principal.kind !== "system_account")
      return reject.forbidden("workflow:run");
    const { connector, workflow } = await findEventBindingTargets(
      scope.db,
      scope.tenant_id,
      input.connector_id,
      input.workflow_id,
    );
    if (connector?.driver !== "mcp" || !connector.enabled) return reject.notFound("MCP connector");
    if (!workflow) return reject.notFound("workflow");
    for (const [permission, type, id] of [
      ["connector:read", "connector", connector.id],
      ["workflow:run", "workflow", workflow.id],
    ] as const) {
      const decision = await can(scope.db, {
        tenant_id: scope.tenant_id,
        principal,
        permission,
        resource: { type, id },
      });
      if (!decision.allow) return reject.forbidden(permission);
    }
    return createEventBinding(scope.db, {
      tenant_id: scope.tenant_id,
      connector_id: input.connector_id,
      workflow_id: input.workflow_id,
      event_name: input.event_name,
      arguments: input.arguments,
      actor_id: principal.id,
      actor_type: principal.kind,
    });
  },
  http: {
    method: "post",
    path: "/v1/mcp/event-bindings",
    tags: ["mcp"],
    body: BindingInput,
    response: Binding,
    success: { status: 201, description: "Created" },
    toInput: ({ json }) => BindingInput.parse(json),
    toBody: (binding) => Binding.parse(binding),
  },
});

export const listExternalMcpEventBindingsOperation = defineOperation<undefined, unknown>({
  id: "external_mcp_event.list",
  summary: "List MCP event bindings",
  permission: "workflow:read",
  effect: "read",
  async handler(scope) {
    if (!scope.principal) return reject.unauthorized();
    return listEventBindings(scope.db, scope.tenant_id, scope.principal.id);
  },
  http: {
    method: "get",
    path: "/v1/mcp/event-bindings",
    tags: ["mcp"],
    response: z.object({ items: z.array(Binding) }),
    success: { status: 200, description: "OK" },
    toInput: () => undefined,
    toBody: (items) => ({ items }),
  },
});

export const deleteExternalMcpEventBindingOperation = defineOperation<{ id: string }, undefined>({
  id: "external_mcp_event.delete",
  summary: "Delete an MCP event binding",
  permission: "workflow:run",
  effect: "write",
  audit: AuditAction.MCP_EVENT_BINDING_DELETED,
  async handler(scope, input) {
    if (!scope.principal) return reject.unauthorized();
    const deleted = await deleteEventBinding(
      scope.db,
      scope.tenant_id,
      scope.principal.id,
      input.id,
    );
    if (!deleted.length) return reject.notFound("MCP event binding");
    return undefined;
  },
  http: {
    method: "delete",
    path: "/v1/mcp/event-bindings/{id}",
    tags: ["mcp"],
    params: z.object({ id: z.string().uuid() }),
    response: z.null(),
    toBody: () => null,
    success: { status: 204, description: "Deleted", empty: true },
    toInput: ({ param }) => param as { id: string },
  },
});
