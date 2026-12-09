import type { AiModelRole } from "@shared/llm-providers.ts";
import { modelFitsRole } from "@shared/model-role-capability.ts";
import { and, asc, eq, inArray, isNotNull } from "drizzle-orm";
import { AuditAction, auditAwait } from "../../audit/index.ts";
import { connectionPolicyRefusal, getConfig } from "../../config/index.ts";
import {
  type Executor,
  llmConnections,
  llmRoleRoutes,
  tenants,
  withTenantScope,
} from "../../db/index.ts";
import { settingSecretName } from "../../runtime-config/index.ts";
import type { ConnectionActor } from "./connections.ts";

type Target = Pick<typeof llmRoleRoutes.$inferInsert, "connection_id" | "model">;

export function readAiRoleRoutes(db: Executor, tenantId: string, role?: AiModelRole) {
  return withTenantScope(db, tenantId, (tx) =>
    tx
      .select({
        role: llmRoleRoutes.role,
        connection_id: llmRoleRoutes.connection_id,
        model: llmRoleRoutes.model,
        kind: llmConnections.kind,
        region: llmConnections.region,
        base_url: llmConnections.base_url,
        preset_id: llmConnections.preset_id,
        has_key: isNotNull(llmConnections.secret_version).mapWith(Boolean),
        workspace_credential: eq(
          llmConnections.secret_name,
          settingSecretName(tenantId, ["llm", "api_key"]),
        ).mapWith(Boolean),
        last_test: llmConnections.last_test_result,
      })
      .from(llmRoleRoutes)
      .innerJoin(
        llmConnections,
        and(
          eq(llmRoleRoutes.connection_id, llmConnections.id),
          eq(llmRoleRoutes.tenant_id, llmConnections.tenant_id),
        ),
      )
      .where(and(eq(llmRoleRoutes.tenant_id, tenantId), role && eq(llmRoleRoutes.role, role)))
      .orderBy(asc(llmRoleRoutes.role), asc(llmRoleRoutes.position)),
  );
}

export function replaceAiRoleRoute(
  db: Executor,
  actor: ConnectionActor,
  role: AiModelRole,
  targets: Target[],
  auditNote: Readonly<Record<string, unknown>> = {},
) {
  return withTenantScope(db, actor.tenant_id, (scoped) =>
    scoped.transaction(async (tx) => {
      await tx
        .select({ id: tenants.id })
        .from(tenants)
        .where(eq(tenants.id, actor.tenant_id))
        .for("update");
      if (targets.length) {
        const ids = [...new Set(targets.map((target) => target.connection_id))];
        const owned = await tx
          .select({
            id: llmConnections.id,
            kind: llmConnections.kind,
            base_url: llmConnections.base_url,
            region: llmConnections.region,
          })
          .from(llmConnections)
          .where(
            and(eq(llmConnections.tenant_id, actor.tenant_id), inArray(llmConnections.id, ids)),
          )
          .for("key share");
        if (owned.length !== ids.length) return "missing_connection" as const;
        if (
          owned.some((row) =>
            connectionPolicyRefusal(getConfig(actor.tenant_id).llm.connection_policy, row),
          )
        )
          return "policy_refused" as const;
        const kinds = new Map(owned.map((row) => [row.id.toLowerCase(), row.kind]));
        if (
          targets.some((target) => {
            const kind = kinds.get(target.connection_id.toLowerCase());
            return kind === undefined || !modelFitsRole(role, kind, target.model);
          })
        )
          return "capability_missing" as const;
      }
      await tx
        .delete(llmRoleRoutes)
        .where(and(eq(llmRoleRoutes.tenant_id, actor.tenant_id), eq(llmRoleRoutes.role, role)));
      if (targets.length)
        await tx.insert(llmRoleRoutes).values(
          targets.map((target, position) => ({
            ...target,
            tenant_id: actor.tenant_id,
            role,
            position,
          })),
        );
      await auditAwait(
        {
          ...actor,
          action: AuditAction.SETTINGS_CHANGED,
          resource_type: "llm_role_route",
          resource_id: role,
          metadata: { targets, ...auditNote },
        },
        tx,
      );
      return "saved" as const;
    }),
  );
}
