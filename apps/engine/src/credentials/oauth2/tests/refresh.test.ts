import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { connectors, tenants, vaultItems } from "../../../db/schema/index.ts";
import { createTestDb, type TestDb } from "../../../db/tests/setup.ts";
import { getCredentialForConnector, upsertCredential } from "../../service.ts";
import { __resetOAuth2CacheForTests, runClientCredentialsGrant } from "../client.ts";
import { refreshIfStale } from "../refresh-worker.ts";
import { type MockOAuthServer, startMockOAuthServer } from "./mock-server.ts";

let ctx: TestDb;
let mock: MockOAuthServer;
let tenantId: string;
let connectorId: string;

beforeAll(async () => {
  ctx = await createTestDb("oauth2_refresh");
  mock = await startMockOAuthServer();
  __resetOAuth2CacheForTests();
  const [t] = await ctx.db
    .insert(tenants)
    .values({ slug: "rt", display_name: "refresh tenant" })
    .returning();
  tenantId = t!.id;
  const [c] = await ctx.db
    .insert(connectors)
    .values({
      tenant_id: tenantId,
      slug: "rt-svc",
      display_name: "RT service",
      driver: "http",
      environment: "dev",
      auth_type: "oauth2",
      base_url: "https://example.test",
      config: {
        oauth: {
          issuer_url: mock.baseUrl,
          client_id: "rt-client",
          client_secret: "rt-secret",
          scope: "read",
        },
      },
    })
    .returning();
  connectorId = c!.id;
});

afterAll(async () => {
  await mock.close();
  __resetOAuth2CacheForTests();
  await ctx.cleanup();
});

describe("oauth2 refresh", () => {
  test("refreshes a brokered credential without local client credentials", async () => {
    const credential = await upsertCredential(
      {
        tenant_id: tenantId,
        connector_id: connectorId,
        environment: "dev",
        mode: "oauth2",
        value: { mode: "oauth2", access_token: "broker-old", token_type: "Bearer" },
        oauth2_refresh_token: "broker-refresh",
        oauth2_expires_at: new Date(0),
        actor_id: null,
      },
      ctx.db,
    );
    await ctx.db
      .update(vaultItems)
      .set({ fields: { broker_provider: "github" } })
      .where(and(eq(vaultItems.id, credential.id), eq(vaultItems.tenant_id, tenantId)));
    const fetched = await getCredentialForConnector(tenantId, connectorId, "dev", ctx.db);
    if (fetched?.value.mode !== "oauth2") throw new Error("wrong broker credential");
    const refreshed = await refreshIfStale(ctx.db, tenantId, fetched.row, fetched.value, {
      brokerRefresh: async ({ provider, refresh_token }) => {
        expect(provider).toBe("github");
        expect(refresh_token).toBe("broker-refresh");
        return {
          access_token: "broker-new",
          refresh_token: "broker-rotated",
          expires_in: 3600,
        };
      },
    });
    expect(refreshed).toMatchObject({
      access_token: "broker-new",
      refresh_token: "broker-rotated",
    });
    await ctx.db
      .update(vaultItems)
      .set({ fields: {} })
      .where(and(eq(vaultItems.id, credential.id), eq(vaultItems.tenant_id, tenantId)));
  });

  test("stale token is refreshed inline and replaced in the db", async () => {
    mock.setExpiresIn(1);
    const initial = await runClientCredentialsGrant(
      {
        issuer_url: mock.baseUrl,
        client_id: "rt-client",
        client_secret: "rt-secret",
        scope: "read",
      },
      { mode: "permissive" },
    );
    expect(initial.refresh_token).toBeTruthy();

    await upsertCredential(
      {
        tenant_id: tenantId,
        connector_id: connectorId,
        environment: "dev",
        mode: "oauth2",
        value: {
          mode: "oauth2",
          access_token: initial.access_token,
          token_type: initial.token_type,
        },
        oauth2_refresh_token: initial.refresh_token,
        oauth2_expires_at: initial.expires_at,
        actor_id: null,
      },
      ctx.db,
    );
    const issuedBefore = mock.issuedCount();

    await new Promise((r) => setTimeout(r, 1200)); // allow-wall-clock: token-refresh skew window for the OAuth2 fixture clock

    mock.setExpiresIn(3600);

    const fetched = await getCredentialForConnector(tenantId, connectorId, "dev", ctx.db);
    expect(fetched).not.toBeNull();
    if (fetched!.value.mode !== "oauth2") throw new Error("wrong mode");
    const stale = fetched!.value;
    const refreshed = await refreshIfStale(ctx.db, tenantId, fetched!.row, stale);
    expect(refreshed.mode).toBe("oauth2");
    if (refreshed.mode === "oauth2") {
      expect(refreshed.access_token).not.toBe(initial.access_token);
    }
    expect(mock.issuedCount()).toBeGreaterThan(issuedBefore);
    expect(mock.lastGrantType()).toBe("refresh_token");

    const persisted = await getCredentialForConnector(tenantId, connectorId, "dev", ctx.db);
    if (persisted!.value.mode === "oauth2") {
      expect(persisted!.value.access_token).not.toBe(initial.access_token);
    }
  });
});
