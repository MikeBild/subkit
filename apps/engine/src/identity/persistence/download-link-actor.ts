import { and, eq, isNull } from "drizzle-orm";
import { apiKeys, type Executor, systemAccounts, users } from "../../db/index.ts";
import { assertTenantActive } from "../tenant-status.ts";

export interface LinkActor {
  tenant_id: string;
  principal_kind: "user" | "system_account";
  principal_id: string;
  api_key_id?: string;
}

export async function linkActorStillActive(
  db: Executor,
  actor: LinkActor,
  now: Date = new Date(),
): Promise<boolean> {
  try {
    await assertTenantActive(actor.tenant_id, db);
  } catch {
    return false;
  }
  if (actor.api_key_id) {
    const [key] = await db
      .select({ revoked_at: apiKeys.revoked_at, expires_at: apiKeys.expires_at })
      .from(apiKeys)
      .where(and(eq(apiKeys.tenant_id, actor.tenant_id), eq(apiKeys.id, actor.api_key_id)))
      .limit(1);
    if (!key || key.revoked_at !== null) return false;
    if (key.expires_at !== null && key.expires_at.getTime() <= now.getTime()) return false;
  }
  if (actor.principal_kind === "user") {
    const [user] = await db
      .select({ status: users.status })
      .from(users)
      .where(
        and(
          eq(users.tenant_id, actor.tenant_id),
          eq(users.id, actor.principal_id),
          isNull(users.deleted_at),
        ),
      )
      .limit(1);
    return user?.status === "active";
  }
  const [account] = await db
    .select({ id: systemAccounts.id })
    .from(systemAccounts)
    .where(
      and(
        eq(systemAccounts.tenant_id, actor.tenant_id),
        eq(systemAccounts.id, actor.principal_id),
        isNull(systemAccounts.deleted_at),
      ),
    )
    .limit(1);
  return Boolean(account);
}
