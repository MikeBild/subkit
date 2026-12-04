import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq, isNotNull } from "drizzle-orm";
import { sessions, tenants, users } from "../db/schema/index.ts";
import { createHttpTestServer, type HttpTestServer } from "../http/tests/setup.ts";
import { signLoginState } from "./browser-session.ts";
import {
  authenticateLocalPassword,
  type LocalPasswordError,
  localSignInMethods,
  setLocalPassword,
} from "./index.ts";

let ctx: HttpTestServer;
let tenantSlug = "";
let email = "";

beforeAll(async () => {
  ctx = await createHttpTestServer("local-password");
  const [account] = await ctx.db
    .select({ slug: tenants.slug, email: users.email })
    .from(users)
    .innerJoin(tenants, eq(tenants.id, users.tenant_id))
    .where(eq(users.id, ctx.userId));
  if (!account) throw new Error("test account missing");
  tenantSlug = account.slug;
  email = account.email;
}, 120_000);

afterAll(async () => {
  await ctx?.cleanup();
}, 120_000);

async function login(password: string) {
  const state = await signLoginState({ redirect_to: "/cockpit" });
  return fetch(`${ctx.baseUrl}/v1/identity/login/password`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      tenant_slug: tenantSlug,
      email,
      password,
      login_state: state,
    }),
    redirect: "manual",
  });
}

describe("local password fallback", () => {
  test("rejects unsafe passwords before any credential is stored", async () => {
    await expect(
      setLocalPassword(ctx.db, {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        password: "too-short",
      }),
    ).rejects.toMatchObject({ code: "invalid_password" } satisfies Partial<LocalPasswordError>);
  });

  test("ties a verified password to the existing human membership and issues its normal cookie", async () => {
    const password = "a secure local password";
    await setLocalPassword(ctx.db, { tenantId: ctx.tenantId, userId: ctx.userId, password });
    expect((await localSignInMethods(ctx.db)).password).toBe(true);
    const chooser = await fetch(`${ctx.baseUrl}/v1/identity/login/start`, {
      headers: { accept: "text/html", cookie: "sk_locale=en" },
    });
    expect(await chooser.text()).toContain('data-testid="auth-provider-local"');

    await expect(
      authenticateLocalPassword(ctx.db, {
        tenant_slug: tenantSlug,
        email: email.toUpperCase(),
        password,
      }),
    ).resolves.toMatchObject({ tenantId: ctx.tenantId, userId: ctx.userId });
    await expect(
      authenticateLocalPassword(ctx.db, {
        tenant_slug: tenantSlug,
        email,
        password: "the wrong local password",
      }),
    ).resolves.toBeNull();

    const response = await login(password);
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/cockpit");
    expect(response.headers.get("set-cookie")).toContain("subkit_session=");
  });

  test("does not disclose an unknown account and revokes cookies after a password change", async () => {
    const rejected = await login("an incorrect local password");
    expect(rejected.status).toBe(401);
    expect(await rejected.json()).toEqual({ code: "invalid_credentials" });

    const oldPassword = "another secure password";
    const newPassword = "a replacement secure password";
    await setLocalPassword(ctx.db, {
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      password: oldPassword,
    });
    expect((await login(oldPassword)).status).toBe(302);
    await setLocalPassword(ctx.db, {
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      password: newPassword,
    });
    const revoked = await ctx.db
      .select({ id: sessions.id })
      .from(sessions)
      .where(
        and(
          eq(sessions.tenant_id, ctx.tenantId),
          eq(sessions.user_id, ctx.userId),
          isNotNull(sessions.revoked_at),
        ),
      );
    expect(revoked.length).toBeGreaterThan(0);
    expect((await login(oldPassword)).status).toBe(401);
    expect((await login(newPassword)).status).toBe(302);
  });
});
