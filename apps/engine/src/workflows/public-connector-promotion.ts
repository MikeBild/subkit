import type { ResolvedPrincipal } from "../auth/index.ts";
import { ConnectorPromotionError, promoteConnector } from "../connectors/index.ts";
import type { Executor } from "../db/index.ts";
import { can } from "../rbac/index.ts";
import {
  type ProductionConnectorPromotion,
  productionConnectorPromotions,
} from "./authority-environments.ts";

export const PUBLIC_PROMOTION_REQUEST_SOURCE = "workflow_activation";

export interface PublicConnectorPromotionResult extends ProductionConnectorPromotion {
  audit_log_ids: string[];
}

function fail(code: string, message: string, details: Record<string, unknown>): never {
  throw Object.assign(new Error(message), { code, details });
}

export function publicConnectorsToPromote(
  db: Executor,
  input: { tenant_id: string; workflow_id: string; workflow_version_id: string },
): Promise<ProductionConnectorPromotion[]> {
  return productionConnectorPromotions(db, input);
}

export async function promotePublicConnectorsForProduction(
  tx: Executor,
  principal: ResolvedPrincipal,
  workflow_id: string,
  input: { workflow_version_id: string; execution_environment: "dev" | "prod" },
): Promise<PublicConnectorPromotionResult[]> {
  if (input.execution_environment !== "prod") return [];
  const candidates = await publicConnectorsToPromote(tx, {
    tenant_id: principal.tenant_id,
    workflow_id,
    workflow_version_id: input.workflow_version_id,
  });
  for (const candidate of candidates) {
    const decision = await can(tx, {
      tenant_id: principal.tenant_id,
      principal,
      permission: "connector:promote",
      resource: { type: "connector", id: candidate.connector_id },
    });
    if (!decision.allow)
      fail(
        "authority_permission_denied",
        `connector:promote permission is required to move ${candidate.display_name} to Production`,
        { required: "connector:promote", connector_id: candidate.connector_id },
      );
  }
  const promoted: PublicConnectorPromotionResult[] = [];
  for (const candidate of candidates) {
    try {
      const result = await promoteConnector(
        {
          tenant_id: principal.tenant_id,
          source_connector_id: candidate.connector_id,
          strategy: "move",
          idempotency_key: [
            "workflow-activation",
            workflow_id,
            input.workflow_version_id,
            candidate.connector_id,
            "move",
          ].join(":"),
          actor_id: principal.id,
          actor_type: principal.kind,
          request_source: PUBLIC_PROMOTION_REQUEST_SOURCE,
        },
        tx,
      );
      promoted.push({ ...candidate, audit_log_ids: result.audit_log_ids });
    } catch (error) {
      if (error instanceof ConnectorPromotionError)
        fail("connector_promotion_failed", error.message, {
          connector_id: candidate.connector_id,
          reason: error.code,
        });
      throw error;
    }
  }
  return promoted;
}
