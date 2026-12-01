import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Actor } from "../../audit/index.ts";
import { AuditAction, auditActor, auditAwait, resolveActor } from "../../audit/index.ts";
import { type Executor, vaultItems, withTenantScope } from "../../db/index.ts";
import type { RequestSource } from "../../observability/index.ts";
import { invalidateTenantState } from "../../operator/index.ts";
import { emitCredentialChange } from "../../pubsub/index.ts";
import {
  type CredentialUseSnapshot,
  type VerifiedProviderIdentity,
  VerifiedProviderIdentitySchema,
} from "../provider-identity.ts";

export async function recordCredentialProviderIdentity(
  input: {
    tenant_id: string;
    snapshot: CredentialUseSnapshot;
    identity: VerifiedProviderIdentity | null;
    request_source: RequestSource;
  },
  db: Executor,
): Promise<void> {
  const credentialId = input.snapshot.credential_id;
  const generation = input.snapshot.credential_generation;
  if (!credentialId || generation === null) return;
  const identity = input.identity ? VerifiedProviderIdentitySchema.parse(input.identity) : null;
  await withTenantScope(db, input.tenant_id, async (tx) => {
    const rows = await tx
      .update(vaultItems)
      .set({ verified_identity: identity })
      .where(
        and(
          eq(vaultItems.tenant_id, input.tenant_id),
          eq(vaultItems.id, credentialId),
          eq(vaultItems.connector_id, input.snapshot.connector_id),
          eq(vaultItems.environment, input.snapshot.environment),
          eq(vaultItems.credential_generation, generation),
          inArray(vaultItems.mode, ["oauth2_client", "oauth2_private_key"]),
          sql`${vaultItems.verified_identity} IS DISTINCT FROM ${identity ? JSON.stringify(identity) : null}::jsonb`,
        ),
      )
      .returning({ id: vaultItems.id });
    const row = rows[0];
    if (!row) return;
    await auditAwait(
      {
        tenant_id: input.tenant_id,
        actor_type: "system",
        actor_id: null,
        action: AuditAction.VAULT_ITEM_UPDATED,
        resource_type: "vault_item",
        resource_id: row.id,
        result: "success",
        metadata: {
          reason: "provider_identity_observed",
          request_source: input.request_source,
        },
      },
      tx,
    );
  });
}

export async function credentialExists(
  db: Executor,
  tenant_id: string,
  credential_id: string,
): Promise<boolean> {
  const rows = await withTenantScope(db, tenant_id, (tx) =>
    tx
      .select({ id: vaultItems.id })
      .from(vaultItems)
      .where(and(eq(vaultItems.tenant_id, tenant_id), eq(vaultItems.id, credential_id)))
      .limit(1),
  );
  return rows.length > 0;
}

export async function findLiveCredential(
  db: Executor,
  tenant_id: string,
  credential_id: string,
): Promise<typeof vaultItems.$inferSelect | null> {
  const [row] = await withTenantScope(db, tenant_id, (tx) =>
    tx
      .select()
      .from(vaultItems)
      .where(
        and(
          eq(vaultItems.tenant_id, tenant_id),
          eq(vaultItems.id, credential_id),
          isNull(vaultItems.deleted_at),
        ),
      )
      .limit(1),
  );
  return row ?? null;
}

export async function deleteCredential(
  tenant_id: string,
  credential_id: string,
  actor_input: string | Actor | null,
  db: Executor,
): Promise<boolean> {
  const ok = await withTenantScope(db, tenant_id, async (tx) => {
    const deleted = await tx
      .delete(vaultItems)
      .where(and(eq(vaultItems.tenant_id, tenant_id), eq(vaultItems.id, credential_id)))
      .returning({ connector_id: vaultItems.connector_id });
    if (deleted.length === 0) return false;
    await emitCredentialChange(tx, tenant_id, deleted[0]?.connector_id);
    await auditAwait(
      {
        tenant_id,
        ...(typeof actor_input === "string"
          ? resolveActor({ tenant_id, actor_id: actor_input })
          : actor_input
            ? auditActor(actor_input)
            : resolveActor({ tenant_id, actor_id: null })),
        action: AuditAction.VAULT_ITEM_DELETED,
        resource_type: "vault_item",
        resource_id: credential_id,
        result: "success",
        metadata: {},
      },
      tx,
    );
    return true;
  });
  if (ok) invalidateTenantState(tenant_id);
  return ok;
}
