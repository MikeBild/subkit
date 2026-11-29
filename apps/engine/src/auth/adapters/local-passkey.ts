import {
  type AuthenticationResponseJSON,
  generateAuthenticationOptions,
  generateRegistrationOptions,
  type RegistrationResponseJSON,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { and, eq, gt, isNull } from "drizzle-orm";
import { getConfig } from "../../config/index.ts";
import {
  type Db,
  type Executor,
  localPasskeyChallenges,
  localPasskeys,
  type ScopedTx,
  tenants,
  users,
  withSystemScope,
  withTenantScope,
} from "../../db/index.ts";

const CHALLENGE_LIFETIME_MS = 5 * 60 * 1000;
const RP_NAME = "SubKit";

export class LocalPasskeyError extends Error {
  constructor(readonly code: "invalid_request" | "challenge_expired" | "verification_failed") {
    super(code);
    this.name = "LocalPasskeyError";
  }
}

type PasskeyUser = { tenantId: string; userId: string; email: string };

function relyingParty(requestUrl: string): { id: string; origin: string } {
  const configured = getConfig().server.public_base_url;
  const origin = new URL(configured || requestUrl).origin;
  const id = new URL(origin).hostname;
  if (!id) throw new LocalPasskeyError("invalid_request");
  return { id, origin };
}

async function saveChallenge(
  db: Executor,
  user: PasskeyUser,
  kind: "registration" | "authentication",
  challenge: string,
  loginState?: string,
): Promise<string> {
  const expiresAt = new Date(Date.now() + CHALLENGE_LIFETIME_MS);
  const [saved] = await withTenantScope(db, user.tenantId, async (tx) =>
    tx
      .insert(localPasskeyChallenges)
      .values({
        tenant_id: user.tenantId,
        user_id: user.userId,
        kind,
        challenge,
        ...(loginState ? { login_state: loginState } : {}),
        expires_at: expiresAt,
      })
      .returning({ id: localPasskeyChallenges.id }),
  );
  if (!saved) throw new Error("could not save passkey challenge");
  return saved.id;
}

async function activeChallenge(
  db: Executor,
  id: string,
  kind: "registration" | "authentication",
  user?: PasskeyUser,
) {
  const read = (tx: ScopedTx) =>
    tx
      .select()
      .from(localPasskeyChallenges)
      .where(
        and(
          eq(localPasskeyChallenges.id, id),
          eq(localPasskeyChallenges.kind, kind),
          user && eq(localPasskeyChallenges.tenant_id, user.tenantId),
          user && eq(localPasskeyChallenges.user_id, user.userId),
          isNull(localPasskeyChallenges.consumed_at),
          gt(localPasskeyChallenges.expires_at, new Date()),
        ),
      )
      .limit(1);
  const [challenge] = user
    ? await withTenantScope(db, user.tenantId, read)
    : await withSystemScope(db, "local passkey authentication challenge lookup", read);
  if (!challenge) throw new LocalPasskeyError("challenge_expired");
  return challenge;
}

async function consumeChallenge(
  db: Executor,
  challenge: typeof localPasskeyChallenges.$inferSelect,
): Promise<void> {
  const updated = await withTenantScope(db, challenge.tenant_id, async (tx) =>
    tx
      .update(localPasskeyChallenges)
      .set({ consumed_at: new Date(), updated_at: new Date() })
      .where(
        and(
          eq(localPasskeyChallenges.id, challenge.id),
          eq(localPasskeyChallenges.tenant_id, challenge.tenant_id),
          eq(localPasskeyChallenges.user_id, challenge.user_id),
          isNull(localPasskeyChallenges.consumed_at),
          gt(localPasskeyChallenges.expires_at, new Date()),
        ),
      )
      .returning({ id: localPasskeyChallenges.id }),
  );
  if (!updated[0]) throw new LocalPasskeyError("challenge_expired");
}

export async function registrationOptions(
  db: Db,
  user: PasskeyUser,
  requestUrl: string,
): Promise<{
  challenge_id: string;
  options: Awaited<ReturnType<typeof generateRegistrationOptions>>;
}> {
  const rp = relyingParty(requestUrl);
  const existing = await withTenantScope(db, user.tenantId, async (tx) =>
    tx
      .select({ id: localPasskeys.credential_id, transports: localPasskeys.transports })
      .from(localPasskeys)
      .where(
        and(eq(localPasskeys.tenant_id, user.tenantId), eq(localPasskeys.user_id, user.userId)),
      ),
  );
  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID: rp.id,
    userName: user.email,
    userID: new TextEncoder().encode(user.userId),
    userDisplayName: user.email,
    attestationType: "none",
    excludeCredentials: existing.map((credential) => ({
      id: credential.id,
      transports: credential.transports as never,
    })),
    authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
  });
  const challenge_id = await saveChallenge(db, user, "registration", options.challenge);
  return { challenge_id, options };
}

export async function completeRegistration(
  db: Db,
  user: PasskeyUser,
  requestUrl: string,
  challengeId: string,
  response: RegistrationResponseJSON,
): Promise<void> {
  const challenge = await activeChallenge(db, challengeId, "registration", user);
  const rp = relyingParty(requestUrl);
  const verified = await verifyRegistrationResponse({
    response,
    expectedChallenge: challenge.challenge,
    expectedOrigin: rp.origin,
    expectedRPID: rp.id,
    requireUserVerification: true,
  });
  if (!verified.verified || !verified.registrationInfo)
    throw new LocalPasskeyError("verification_failed");
  const info = verified.registrationInfo;
  await withTenantScope(db, user.tenantId, (scoped) =>
    scoped.transaction(async (tx) => {
      await consumeChallenge(tx, challenge);
      await tx.insert(localPasskeys).values({
        tenant_id: user.tenantId,
        user_id: user.userId,
        credential_id: info.credential.id,
        public_key: info.credential.publicKey,
        counter: info.credential.counter,
        transports: response.response.transports ?? [],
        device_type: info.credentialDeviceType,
        backed_up: info.credentialBackedUp,
      });
    }),
  );
}

export async function authenticationOptions(
  db: Db,
  input: { tenantSlug: string; email: string; loginState: string; requestUrl: string },
): Promise<{
  challenge_id: string;
  options: Awaited<ReturnType<typeof generateAuthenticationOptions>>;
}> {
  const [account] = await db
    .select({ tenantId: tenants.id, userId: users.id, email: users.email })
    .from(tenants)
    .innerJoin(users, eq(users.tenant_id, tenants.id))
    .where(
      and(
        eq(tenants.slug, input.tenantSlug),
        eq(users.email, input.email),
        eq(users.status, "active"),
      ),
    )
    .limit(1);
  if (!account) throw new LocalPasskeyError("verification_failed");
  const credentials = await withTenantScope(db, account.tenantId, async (tx) =>
    tx
      .select({ id: localPasskeys.credential_id, transports: localPasskeys.transports })
      .from(localPasskeys)
      .where(
        and(
          eq(localPasskeys.tenant_id, account.tenantId),
          eq(localPasskeys.user_id, account.userId),
        ),
      ),
  );
  if (!credentials.length) throw new LocalPasskeyError("verification_failed");
  const options = await generateAuthenticationOptions({
    rpID: relyingParty(input.requestUrl).id,
    allowCredentials: credentials.map((credential) => ({
      id: credential.id,
      transports: credential.transports as never,
    })),
    userVerification: "required",
  });
  const challenge_id = await saveChallenge(
    db,
    account,
    "authentication",
    options.challenge,
    input.loginState,
  );
  return { challenge_id, options };
}

export async function completeAuthentication(
  db: Db,
  requestUrl: string,
  challengeId: string,
  response: AuthenticationResponseJSON,
): Promise<{ tenantId: string; userId: string; loginState: string }> {
  const challenge = await activeChallenge(db, challengeId, "authentication");
  const [credential] = await withTenantScope(db, challenge.tenant_id, async (tx) =>
    tx
      .select()
      .from(localPasskeys)
      .where(
        and(
          eq(localPasskeys.tenant_id, challenge.tenant_id),
          eq(localPasskeys.user_id, challenge.user_id),
          eq(localPasskeys.credential_id, response.id),
        ),
      )
      .limit(1),
  );
  if (!credential) throw new LocalPasskeyError("verification_failed");
  const rp = relyingParty(requestUrl);
  const verified = await verifyAuthenticationResponse({
    response,
    expectedChallenge: challenge.challenge,
    expectedOrigin: rp.origin,
    expectedRPID: rp.id,
    credential: {
      id: credential.credential_id,
      publicKey: Uint8Array.from(credential.public_key),
      counter: credential.counter,
      transports: credential.transports,
    },
    requireUserVerification: true,
  });
  if (!verified.verified) throw new LocalPasskeyError("verification_failed");
  await withTenantScope(db, challenge.tenant_id, (scoped) =>
    scoped.transaction(async (tx) => {
      await consumeChallenge(tx, challenge);
      const updated = await tx
        .update(localPasskeys)
        .set({
          counter: verified.authenticationInfo.newCounter,
          device_type: verified.authenticationInfo.credentialDeviceType,
          backed_up: verified.authenticationInfo.credentialBackedUp,
          last_used_at: new Date(),
          updated_at: new Date(),
        })
        .where(
          and(eq(localPasskeys.id, credential.id), eq(localPasskeys.counter, credential.counter)),
        )
        .returning({ id: localPasskeys.id });
      if (!updated[0]) throw new LocalPasskeyError("verification_failed");
    }),
  );
  if (!challenge.login_state) throw new LocalPasskeyError("verification_failed");
  return {
    tenantId: challenge.tenant_id,
    userId: challenge.user_id,
    loginState: challenge.login_state,
  };
}
