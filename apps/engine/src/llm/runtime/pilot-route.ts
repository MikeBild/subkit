import type { Executor } from "../../db/index.ts";
import { operatorTenantId } from "../../rbac/index.ts";
import { LlmAccessMissing, WORKSPACE_AI_ACCESS_MISSING } from "../errors.ts";
import { readAiConnectionForRuntime } from "../persistence/connections.ts";
import { readAiRoleRoutes } from "../persistence/role-routes.ts";
import type { LlmProviderKind } from "../types.ts";
import { connectionModel } from "./connection-model.ts";
import { loadConnectionQuote } from "./connection-pricing.ts";
import { connectionProvider } from "./connection-transport.ts";

export const PILOT_LIMITS = {
  max_input_tokens: 180_000,
  max_output_tokens: 2_048,
  input_per_million: 2,
  output_per_million: 10,
} as const;

export const PILOT_MAX_COST_EUR =
  Math.ceil(
    ((PILOT_LIMITS.max_input_tokens * PILOT_LIMITS.input_per_million +
      PILOT_LIMITS.max_output_tokens * PILOT_LIMITS.output_per_million) /
      1_000_000) *
      1_000_000,
  ) / 1_000_000;

const PRICE_CURRENCIES = new Set(["EUR", "USD"]);

export type PilotRouteStatus =
  | "ready"
  | "not_assigned"
  | "missing_key"
  | "policy_refused"
  | "missing_price"
  | "price_above_limit";

export interface PilotRoute {
  operator_tenant_id: string;
  connection_id: string;
  provider: LlmProviderKind;
  model: string;
  max_input_tokens: number;
  max_output_tokens: number;
  max_cost_eur: number;
}

export async function pilotRouteForTenant(
  db: Executor,
  tenantId: string,
): Promise<{ status: PilotRouteStatus; route: PilotRoute | null }> {
  const [assignment] = await readAiRoleRoutes(db, tenantId, "pilot");
  if (!assignment) return { status: "not_assigned", route: null };
  const connection = await readAiConnectionForRuntime(db, tenantId, assignment.connection_id);
  if (!connection?.key) return { status: "missing_key", route: null };
  if (connection.policyRefusal) return { status: "policy_refused", route: null };
  const quote = await loadConnectionQuote(db, tenantId, connection, assignment.model);
  if (!quote || !PRICE_CURRENCIES.has(quote.currency.trim().toUpperCase()))
    return { status: "missing_price", route: null };
  if (
    quote.requestFee > 0 ||
    quote.rate.input_per_mtok > PILOT_LIMITS.input_per_million ||
    quote.rate.output_per_mtok > PILOT_LIMITS.output_per_million
  )
    return { status: "price_above_limit", route: null };
  return {
    status: "ready",
    route: {
      operator_tenant_id: tenantId,
      connection_id: assignment.connection_id,
      provider: connectionProvider(assignment.kind),
      model: assignment.model,
      max_input_tokens: PILOT_LIMITS.max_input_tokens,
      max_output_tokens: PILOT_LIMITS.max_output_tokens,
      max_cost_eur: PILOT_MAX_COST_EUR,
    },
  };
}

export async function pilotRoute(db: Executor): Promise<PilotRoute | null> {
  const operator = await operatorTenantId(db);
  if (!operator) return null;
  return (await pilotRouteForTenant(db, operator)).route;
}

export async function loadPilotLanguageModel(db: Executor, route: PilotRoute) {
  const operator = await operatorTenantId(db);
  if (operator !== route.operator_tenant_id)
    throw new LlmAccessMissing(WORKSPACE_AI_ACCESS_MISSING);
  const connection = await readAiConnectionForRuntime(db, operator, route.connection_id);
  if (!connection?.key || connection.policyRefusal)
    throw new LlmAccessMissing(WORKSPACE_AI_ACCESS_MISSING);
  const model = connectionModel(db, operator, connection, route.model);
  if (!model) throw new LlmAccessMissing(WORKSPACE_AI_ACCESS_MISSING);
  return model.language;
}
