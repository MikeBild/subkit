import type { AiModelRole } from "@shared/llm-providers.ts";
import { connectionPolicyRefusal, getConfig } from "../../config/index.ts";
import type { Executor } from "../../db/index.ts";
import { contextCapFor } from "../accounting/count.ts";
import { readAiConnectionForRuntime } from "../persistence/connections.ts";
import { readAiRoleRoutes } from "../persistence/role-routes.ts";
import type { ModelRoute, ModelRouteTarget } from "../types.ts";
import { connectionProvider } from "./connection-transport.ts";

export async function eligibleRoleAssignments(db: Executor, tenantId: string, role: AiModelRole) {
  const rows = await readAiRoleRoutes(db, tenantId, role);
  const policy = getConfig(tenantId).llm.connection_policy;
  const allowed = rows.filter(
    (row) => !connectionPolicyRefusal(policy, { ...row, id: row.connection_id }),
  );
  const workspaceCredentialIds = [
    ...new Set(allowed.filter((row) => row.workspace_credential).map((row) => row.connection_id)),
  ];
  const routes = await Promise.all(
    workspaceCredentialIds.map((id) => readAiConnectionForRuntime(db, tenantId, id)),
  );
  const available = new Set(routes.filter((route) => route?.key).map((route) => route?.id));
  return allowed.filter((row) => !row.workspace_credential || available.has(row.connection_id));
}

export async function namedModelRoute(
  db: Executor,
  tenantId: string,
  role: AiModelRole,
): Promise<ModelRoute | null> {
  return modelRouteFromAssignments(tenantId, await eligibleRoleAssignments(db, tenantId, role));
}

export function modelRouteFromAssignments(
  tenantId: string,
  rows: Awaited<ReturnType<typeof readAiRoleRoutes>>,
): ModelRoute | null {
  const targets = rows.map(({ model, kind, connection_id, last_test }) => {
    const report = last_test?.model === model ? last_test : null;
    const checks = report?.results;
    return {
      model,
      provider: connectionProvider(kind),
      connection_id,
      context_cap:
        report?.context_tokens ?? report?.model_max_context_tokens ?? contextCapFor(model),
      text_only: checks?.tools === false || (checks?.streaming === true && checks.tools !== true),
    };
  });
  return routeForTargets(tenantId, targets);
}

export function routeForTargets(tenantId: string, targets: ModelRouteTarget[]): ModelRoute | null {
  const [primary, fallback] = targets;
  if (!primary) return null;
  return {
    tenant_id: tenantId,
    primary: primary.model,
    provider: primary.provider,
    fallback: fallback?.model ?? "",
    fallback_provider: fallback?.provider ?? primary.provider,
    context_cap: Math.min(
      ...targets.map((target) => target.context_cap ?? contextCapFor(target.model)),
    ),
    targets,
  };
}
