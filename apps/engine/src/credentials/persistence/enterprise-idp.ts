import { and, eq, isNull } from "drizzle-orm";
import { decryptSecret } from "../../crypto/index.ts";
import { type Executor, vaultItems, withTenantScope } from "../../db/index.ts";
import { deserializePlain } from "../credential-value.ts";
import type { CredentialUseSnapshot } from "../provider-identity.ts";

const aadFor = (tenant_id: string, credential_id: string) =>
  `credential:${tenant_id}:${credential_id}`;

export async function getEnterpriseIdpCredential(
  tenant_id: string,
  connector_id: string,
  actor_id: string,
  environment: "dev" | "prod",
  db: Executor,
): Promise<{
  issuer: string;
  id_token: string;
  expires_at: Date | null;
  client_id: string;
  client_secret: string;
  credential_snapshot: CredentialUseSnapshot;
} | null> {
  const [row] = await withTenantScope(db, tenant_id, (tx) =>
    tx
      .select()
      .from(vaultItems)
      .where(
        and(
          eq(vaultItems.tenant_id, tenant_id),
          eq(vaultItems.connector_id, connector_id),
          eq(vaultItems.owner_user_id, actor_id),
          eq(vaultItems.environment, environment),
          eq(vaultItems.mode, "enterprise_idp"),
          isNull(vaultItems.deleted_at),
        ),
      )
      .limit(1),
  );
  if (!row) return null;
  const value = deserializePlain("enterprise_idp", decryptSecret(row, aadFor(tenant_id, row.id)));
  if (value.mode !== "enterprise_idp") return null;
  if (
    value.expires_at &&
    (!Number.isFinite(value.expires_at.getTime()) || value.expires_at <= new Date())
  )
    throw Object.assign(new Error("enterprise identity has expired; sign in again"), {
      code: "enterprise_idp_reauth_required",
    });
  return {
    issuer: value.issuer,
    id_token: value.id_token,
    expires_at: value.expires_at ?? null,
    client_id: value.client_id,
    client_secret: value.client_secret,
    credential_snapshot: {
      connector_id,
      environment,
      credential_id: row.id,
      credential_generation: row.credential_generation,
      connection_id: null,
      access_token_version: null,
      identity: row.verified_identity,
    },
  };
}
