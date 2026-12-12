import type { AiModelRole } from "@shared/llm-providers.ts";
import { connectionPolicyRefusal, getConfig } from "../../config/index.ts";
import type { Executor } from "../../db/index.ts";
import { logger } from "../../logging/index.ts";
import { contextCapFor } from "../accounting/count.ts";
import { listAiConnections, readAiConnectionForRuntime } from "../persistence/connections.ts";
import { readAiRoleRoutes } from "../persistence/role-routes.ts";
import type { ModelRoute, ModelRouteTarget } from "../types.ts";
import { connectionProvider } from "./connection-transport.ts";
import { missingProviderSettings } from "./model-init.ts";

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
      text_only: checks?.tools === false,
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

export function routeOffersModel(route: ModelRoute, model: string): boolean {
  if (route.targets) return route.targets.some((target) => target.model === model);
  return model === route.primary || (route.fallback !== "" && model === route.fallback);
}

function swappedSettingsRoute(route: ModelRoute): ModelRoute {
  const { connection_id, fallback_connection_id, ...rest } = route;
  return {
    ...rest,
    primary: route.fallback,
    provider: route.fallback_provider,
    fallback: route.primary,
    fallback_provider: route.provider,
    context_cap: contextCapFor(route.fallback),
    ...(fallback_connection_id ? { connection_id: fallback_connection_id } : {}),
    ...(connection_id ? { fallback_connection_id: connection_id } : {}),
  };
}

export function preferRouteTarget(route: ModelRoute, model: string | null | undefined): ModelRoute {
  if (!model || model === route.primary) return route;
  if (!route.targets) {
    return route.fallback !== "" && model === route.fallback ? swappedSettingsRoute(route) : route;
  }
  const chosen = route.targets.find((target) => target.model === model);
  if (!chosen || chosen === route.targets[0]) return route;
  const reordered = [chosen, ...route.targets.filter((target) => target !== chosen)];
  return routeForTargets(route.tenant_id, reordered) ?? route;
}

export const CHAT_MODEL_NOT_CONFIGURED = "conversation_model_not_configured";
export const CHAT_MODEL_NOT_CONFIGURED_MESSAGE =
  "Choose one of the chat models configured under Settings → AI & models.";

type ListedConnection = Awaited<ReturnType<typeof listAiConnections>>[number];

function lastTestPassed(connection: ListedConnection): boolean {
  const results = Object.values(connection.last_test_result?.results ?? {});
  return results.includes(true) && !results.includes(false);
}

const fallbackNotices = new Set<string>();

function noticeDroppedFallback(route: ModelRoute, missing: string[], candidates: number) {
  const provider = route.fallback_provider;
  const key = `${route.tenant_id}:${provider}`;
  if (fallbackNotices.has(key)) return;
  fallbackNotices.add(key);
  logger.warn({
    module: "llm",
    action: "fallback.disabled",
    tenant_id: route.tenant_id,
    provider,
    missing,
    candidates,
    msg:
      candidates > 1
        ? `The fallback provider '${provider}' has no key in the workspace settings and ${candidates} ${provider} AI connections qualify, none of them uniquely tested. The fallback is disabled. Assign the fallback connection to the AI roles under Settings → AI & models.`
        : `The fallback provider '${provider}' has no key in the workspace settings (llm.providers.${provider}.api_key) and no ${provider} AI connection with a key is allowed by the workspace policy. The fallback is disabled. Set the key, add one ${provider} AI connection, or assign AI roles under Settings → AI & models.`,
  });
}

export async function withSettingsFallbackAccess(
  db: Executor,
  route: ModelRoute,
): Promise<ModelRoute> {
  if (route.targets || !route.fallback || route.fallback_provider === route.provider) return route;
  const missing = missingProviderSettings(route.fallback_provider, route.tenant_id);
  if (missing.length === 0) return route;
  const usable = (await listAiConnections(db, route.tenant_id)).filter(
    (connection) =>
      connection.kind === route.fallback_provider &&
      connection.has_key &&
      !connection.policy_refusal,
  );
  const tested = usable.filter(lastTestPassed);
  const chosen = usable.length === 1 ? usable[0] : tested.length === 1 ? tested[0] : undefined;
  if (chosen) return { ...route, fallback_connection_id: chosen.id };
  noticeDroppedFallback(route, missing, usable.length);
  return {
    ...route,
    fallback: "",
    fallback_provider: route.provider,
  };
}
