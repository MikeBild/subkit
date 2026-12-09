import { z } from "@hono/zod-openapi";
import { AI_CONNECTION_KINDS, AI_MODEL_ROLES } from "@shared/llm-providers.ts";
import { AuditAction } from "../../audit/index.ts";
import {
  ConnectionModelId,
  pilotRouteForTenant,
  readAiRoleRoutes,
  replaceAiRoleRoute,
} from "../../llm/index.ts";
import { tenantIsOperator } from "../../rbac/index.ts";
import { defineOperation, reject } from "./index.ts";

const Role = z.enum(AI_MODEL_ROLES);
const Target = z.object({ connection_id: z.uuid(), model: ConnectionModelId }).strict();
const PathParams = z.object({ role: Role });
const Body = z
  .object({
    targets: z
      .array(Target)
      .max(3)
      .refine(
        (targets) =>
          new Set(targets.map((t) => `${t.connection_id.toLowerCase()}/${t.model}`)).size ===
          targets.length,
        "Each connection and model pair must be distinct",
      ),
  })
  .strict()
  .openapi("AiRoleRouteBody");
const PilotStatus = z
  .enum([
    "ready",
    "not_assigned",
    "missing_key",
    "policy_refused",
    "missing_price",
    "price_above_limit",
  ])
  .openapi("AiPilotRouteStatus");
const Routes = z
  .object({
    items: z.array(Target.extend({ role: Role, kind: z.enum(AI_CONNECTION_KINDS) })),
    pilot: z
      .object({ status: PilotStatus })
      .optional()
      .describe("Present only for the operator workspace, which funds the hosted trial."),
  })
  .openapi("AiRoleRoutes");
const Route = z.object({ role: Role, targets: z.array(Target) }).openapi("AiRoleRoute");
const path = "/v1/settings/ai/roles";

export const listAiRoleRoutesOperation = defineOperation<
  Record<string, never>,
  z.infer<typeof Routes>
>({
  id: "settings.ai.roles.list",
  summary: "List workspace model role assignments in fallback order",
  permission: "settings:read",
  effect: "read",
  async handler(scope) {
    const rows = await readAiRoleRoutes(scope.db, scope.tenant_id);
    const operator = await tenantIsOperator(scope.db, scope.tenant_id);
    return {
      items: rows.map(({ role, connection_id, model, kind }) => ({
        role,
        connection_id,
        model,
        kind,
      })),
      ...(operator
        ? { pilot: { status: (await pilotRouteForTenant(scope.db, scope.tenant_id)).status } }
        : {}),
    };
  },
  http: {
    method: "get",
    path,
    tags: ["settings"],
    response: Routes,
    success: {
      status: 200,
      description: "Explicit role assignments, ordered by role and priority",
    },
    errors: { 401: "Unauthorized", 403: "Forbidden" },
    toInput: () => ({}),
    toBody: (result) => result,
  },
});

export const setAiRoleRouteOperation = defineOperation<
  z.infer<typeof Route>,
  z.infer<typeof Route>
>({
  id: "settings.ai.roles.set",
  summary: "Replace the ordered connections and models assigned to a workspace role",
  permission: "settings:write",
  requiredPermissions: [{ permission: "identity:write" }],
  effect: "write",
  audit: AuditAction.SETTINGS_CHANGED,
  async handler(scope, input) {
    if (input.role === "pilot") {
      if (!(await tenantIsOperator(scope.db, scope.tenant_id)))
        return reject.forbidden("Only the operator workspace can fund the hosted trial.");
      if (input.targets.length > 1)
        return reject.unprocessable(
          "The hosted trial uses exactly one connection and model.",
          undefined,
          "ai_pilot_single_target",
        );
    }
    const saved = await replaceAiRoleRoute(
      scope.db,
      { tenant_id: scope.tenant_id, actor_id: scope.actor.id, actor_type: scope.actor.type },
      input.role,
      input.targets,
    );
    if (saved === "policy_refused")
      return reject.conflict(
        "The workspace AI policy refuses this connection.",
        undefined,
        "ai_connection_policy_refused",
      );
    if (saved === "capability_missing")
      return reject.unprocessable(
        `The chosen model cannot serve the ${input.role} role. Pick a model with that capability.`,
        undefined,
        "ai_role_capability_missing",
      );
    return saved === "missing_connection" ? reject.notFound("AI connection") : input;
  },
  http: {
    method: "put",
    path: `${path}/{role}`,
    tags: ["settings"],
    params: PathParams,
    body: Body,
    response: Route,
    success: {
      status: 200,
      description: "Saved ordered targets. An empty list clears the assignment.",
    },
    errors: {
      401: "Unauthorized",
      403: "Forbidden",
      404: "Connection not found",
      409: "Connection refused by workspace policy",
      422: "The hosted trial role takes one target, or a model lacks the role's capability",
    },
    toInput: ({ param, json }) => ({
      ...(param as z.infer<typeof PathParams>),
      ...(json as z.infer<typeof Body>),
    }),
    toBody: (result) => result,
  },
});
