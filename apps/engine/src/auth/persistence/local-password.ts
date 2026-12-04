import { and, type Column, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import {
  type Executor,
  localPasskeys,
  localPasswordCredentials,
  sessions,
  tenants,
  userIdentities,
  users,
  withSystemScope,
  withTenantScope,
} from "../../db/index.ts";

import { endCockpitPushForSessions } from "../../identity/index.ts";

export const LOCAL_PASSWORD_PROVIDER_ID = "subkit";

export const LocalPasswordSchema = z
  .string()
  .min(12)
  .max(1024)
  .refine((value) => /\S/.test(value), "must contain a non-whitespace character");

const LocalPasswordLoginSchema = z.object({
  tenant_slug: z.string().trim().min(1).max(120),
  email: z.string().trim().toLowerCase().pipe(z.email()),
  password: LocalPasswordSchema,
});

export type LocalPasswordLoginInput = z.input<typeof LocalPasswordLoginSchema>;

export class LocalPasswordError extends Error {
  constructor(readonly code: "invalid_password" | "user_unavailable" | "identity_conflict") {
    super(code);
    this.name = "LocalPasswordError";
  }
}

function localSubject(userId: string): string {
  return `user:${userId}`;
}

function assertPassword(value: string): void {
  if (!LocalPasswordSchema.safeParse(value).success)
    throw new LocalPasswordError("invalid_password");
}

export async function setLocalPassword(
  db: Executor,
  input: { tenantId: string; userId: string; password: string },
): Promise<void> {
  assertPassword(input.password);
  const hash = await Bun.password.hash(input.password, {
    algorithm: "argon2id",
    memoryCost: 19_456,
    timeCost: 2,
  });
  const changedAt = new Date();

  await withTenantScope(db, input.tenantId, (scoped) =>
    scoped.transaction(async (tx) => {
      const [user] = await tx
        .select({ id: users.id, email: users.email })
        .from(users)
        .where(
          and(
            eq(users.tenant_id, input.tenantId),
            eq(users.id, input.userId),
            eq(users.status, "active"),
            isNull(users.deleted_at),
          ),
        )
        .for("update")
        .limit(1);
      if (!user) throw new LocalPasswordError("user_unavailable");

      const [binding] = await tx
        .select({
          id: userIdentities.id,
          user_id: userIdentities.user_id,
          subject: userIdentities.subject,
        })
        .from(userIdentities)
        .where(
          and(
            eq(userIdentities.tenant_id, input.tenantId),
            eq(userIdentities.provider_id, LOCAL_PASSWORD_PROVIDER_ID),
            eq(userIdentities.user_id, input.userId),
          ),
        )
        .limit(1);
      if (binding && binding.subject !== localSubject(input.userId))
        throw new LocalPasswordError("identity_conflict");
      if (!binding) {
        const [created] = await tx
          .insert(userIdentities)
          .values({
            tenant_id: input.tenantId,
            user_id: input.userId,
            provider_id: LOCAL_PASSWORD_PROVIDER_ID,
            subject: localSubject(input.userId),
            email: user.email.trim().toLowerCase(),
          })
          .onConflictDoNothing()
          .returning({ id: userIdentities.id });
        if (!created) throw new LocalPasswordError("identity_conflict");
      }

      await tx
        .insert(localPasswordCredentials)
        .values({
          tenant_id: input.tenantId,
          user_id: input.userId,
          password_hash: hash,
          password_changed_at: changedAt,
          updated_at: changedAt,
        })
        .onConflictDoUpdate({
          target: [localPasswordCredentials.tenant_id, localPasswordCredentials.user_id],
          set: { password_hash: hash, password_changed_at: changedAt, updated_at: changedAt },
        });

      const revoked = await tx
        .update(sessions)
        .set({ revoked_at: changedAt })
        .where(
          and(
            eq(sessions.tenant_id, input.tenantId),
            eq(sessions.user_id, input.userId),
            isNull(sessions.revoked_at),
          ),
        )
        .returning({ id: sessions.id });
      await endCockpitPushForSessions(
        tx,
        { tenant_id: input.tenantId, session_ids: revoked.map((row) => row.id) },
        "session_replaced",
        { actor_type: "system", actor_id: null },
      );
    }),
  );
}

export async function authenticateLocalPassword(db: Executor, raw: LocalPasswordLoginInput) {
  const input = LocalPasswordLoginSchema.safeParse(raw);
  if (!input.success) return null;
  const [account] = await withSystemScope(db, "local password sign-in account lookup", async (tx) =>
    tx
      .select({
        tenant_id: tenants.id,
        user_id: users.id,
        auth_identity_id: users.auth_identity_id,
        password_hash: localPasswordCredentials.password_hash,
      })
      .from(tenants)
      .innerJoin(users, eq(users.tenant_id, tenants.id))
      .innerJoin(
        localPasswordCredentials,
        and(
          eq(localPasswordCredentials.tenant_id, tenants.id),
          eq(localPasswordCredentials.user_id, users.id),
        ),
      )
      .where(
        and(
          eq(tenants.slug, input.data.tenant_slug),
          eq(users.status, "active"),
          isNull(users.deleted_at),
          eq(tenants.status, "active"),
          isNull(tenants.deleted_at),
          sql`lower(${users.email}) = ${input.data.email}`,
        ),
      )
      .limit(1),
  );
  if (!account || !(await Bun.password.verify(input.data.password, account.password_hash)))
    return null;
  return {
    tenantId: account.tenant_id,
    userId: account.user_id,
    authIdentityId: account.auth_identity_id,
  };
}

function activeLocalAccount(userId: Column, tenantId: Column) {
  return sql`exists (select 1 from ${users} join ${tenants} on ${tenants.id} = ${users.tenant_id} where ${users.id} = ${userId} and ${users.tenant_id} = ${tenantId} and ${users.status} = 'active' and ${users.deleted_at} is null and ${tenants.status} = 'active' and ${tenants.deleted_at} is null)`;
}

export async function localSignInMethods(
  db: Executor,
): Promise<{ password: boolean; passkey: boolean }> {
  return withSystemScope(db, "local sign-in method availability", async (tx) => {
    const [password] = await tx
      .select({ found: sql<number>`1` })
      .from(localPasswordCredentials)
      .where(
        activeLocalAccount(localPasswordCredentials.user_id, localPasswordCredentials.tenant_id),
      )
      .limit(1);
    const [passkey] = await tx
      .select({ found: sql<number>`1` })
      .from(localPasskeys)
      .where(activeLocalAccount(localPasskeys.user_id, localPasskeys.tenant_id))
      .limit(1);
    return { password: Boolean(password), passkey: Boolean(passkey) };
  });
}
