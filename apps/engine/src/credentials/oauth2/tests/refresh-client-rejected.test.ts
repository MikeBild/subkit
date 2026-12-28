import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { connectors, events, tenants } from "../../../db/schema/index.ts";
import { createTestDb, type TestDb } from "../../../db/tests/setup.ts";
import { getCredentialForConnector, upsertCredential } from "../../service.ts";
import { __resetOAuth2CacheForTests } from "../client.ts";
import { refreshIfStale } from "../refresh-worker.ts";
import { type MockOAuthServer, startMockOAuthServer } from "./mock-server.ts";

let ctx: TestDb;
let mock: MockOAuthServer;
let tenantId: string;
let seq = 0;

beforeAll(async () => {
  ctx = await createTestDb("oauth2_refresh_client_rejected");
  mock = await startMockOAuthServer();
  __resetOAuth2CacheForTests();
  const [t] = await ctx.db
    .insert(tenants)
    .values({ slug: "rcr-tenant", display_name: "client rejected tenant" })
    .returning();
  tenantId = t!.id;
});

beforeEach(() => {
  mock.setTokenError(null);
});

afterAll(async () => {
  await mock.close();
  __resetOAuth2CacheForTests();
  await ctx.cleanup();
});

async function connectorWithExpiredToken(): Promise<string> {
  seq += 1;
  const [c] = await ctx.db
    .insert(connectors)
    .values({
      tenant_id: tenantId,
      slug: `rcr-svc-${seq}`,
      display_name: `Client rejected service ${seq}`,
      driver: "http",
      environment: "dev",
      auth_type: "oauth2",
      base_url: "https://example.test",
      config: {
        oauth: {
          issuer_url: mock.baseUrl,
          client_id: `rcr-client-${seq}`,
          client_secret: `rcr-secret-${seq}`,
          scope: "read",
        },
      },
    })
    .returning();
  await upsertCredential(
    {
      tenant_id: tenantId,
      connector_id: c!.id,
      environment: "dev",
      mode: "oauth2",
      value: { mode: "oauth2", access_token: `at-${seq}`, token_type: "Bearer" },
      oauth2_refresh_token: `rt-${seq}`,
      oauth2_expires_at: new Date("2000-01-01T00:00:00.000Z"),
      actor_id: null,
    },
    ctx.db,
  );
  return c!.id;
}

async function refreshAgainst(
  connectorId: string,
  failure: { status: number; body: Record<string, string> },
) {
  const fetched = await getCredentialForConnector(tenantId, connectorId, "dev", ctx.db);
  if (fetched?.value.mode !== "oauth2") throw new Error("seed failed");
  mock.setTokenError(failure);
  await refreshIfStale(ctx.db, tenantId, fetched.row, fetched.value);
  const [row] = await ctx.db.select().from(connectors).where(eq(connectors.id, connectorId));
  return row!;
}

describe("bug #1746: a refused refresh names a rejected OAuth client apart from an expired sign-in", () => {
  for (const code of ["deleted_client", "invalid_client", "unauthorized_client"]) {
    test(`${code} is recorded as a rejected client, without the provider's description`, async () => {
      const id = await connectorWithExpiredToken();
      const row = await refreshAgainst(id, {
        status: 401,
        body: { error: code, error_description: "The OAuth client was deleted. secret-detail" },
      });
      expect(row.needs_reauth).toBe(true);
      expect(row.auth_failed_reason).toBe(`oauth2_client_rejected:${code}`);
      const emitted = await ctx.db
        .select({ payload: events.payload })
        .from(events)
        .where(eq(events.tenant_id, tenantId));
      expect(JSON.stringify(emitted)).not.toContain("secret-detail");
    });
  }

  test("invalid_grant keeps today's reason: the refresh token was rejected", async () => {
    const id = await connectorWithExpiredToken();
    const row = await refreshAgainst(id, {
      status: 400,
      body: { error: "invalid_grant", error_description: "Token has been expired or revoked." },
    });
    expect(row.needs_reauth).toBe(true);
    expect(row.auth_failed_reason).toBe("oauth2 refresh token rejected by the IdP");
  });

  for (const failure of [
    { status: 503, body: {} },
    { status: 500, body: { error: "server_error" } },
    { status: 503, body: { error: "temporarily_unavailable" } },
    { status: 429, body: {} },
  ]) {
    test(`a temporary answer (${failure.status} ${failure.body.error ?? "without code"}) does not mark the sign-in as expired`, async () => {
      const id = await connectorWithExpiredToken();
      const row = await refreshAgainst(id, failure);
      expect(row.needs_reauth).toBe(false);
      expect(row.auth_failed_reason).toBeNull();
    });
  }

  test("an unreachable token endpoint does not mark the sign-in as expired", async () => {
    const id = await connectorWithExpiredToken();
    await ctx.db
      .update(connectors)
      .set({
        config: {
          oauth: {
            issuer_url: "http://127.0.0.1:9",
            authorization_endpoint: "http://127.0.0.1:9/authorize",
            token_endpoint: "http://127.0.0.1:9/token",
            client_id: "rcr-unreachable",
            client_secret: "rcr-unreachable-secret",
          },
        },
      })
      .where(eq(connectors.id, id));
    const fetched = await getCredentialForConnector(tenantId, id, "dev", ctx.db);
    if (fetched?.value.mode !== "oauth2") throw new Error("seed failed");
    await refreshIfStale(ctx.db, tenantId, fetched.row, fetched.value);
    const [row] = await ctx.db.select().from(connectors).where(eq(connectors.id, id));
    expect(row?.needs_reauth).toBe(false);
  });
});
