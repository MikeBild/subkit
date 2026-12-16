import { describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { mcpOauthStates, vaultItems } from "../../db/schema/index.ts";
import { withMcpCredentialObserver } from "./credential-observation.ts";
import { makeMcpOAuthProvider } from "./oauth-provider.ts";
import {
  ctx,
  FAKE_ISSUER,
  FAKE_REDIRECT_URI,
  FAKE_SERVER_URL,
  makeInteractiveProvider,
  makeNonInteractiveProvider,
  saveRefreshResponse,
  seedOAuth2Server,
  seedStateRow,
  setupOauthProvider,
  tenantA,
  tenantB,
} from "./tests/oauth-provider-fixtures.ts";

setupOauthProvider();

describe("McpDbOAuthClientProvider.redirectToAuthorization", () => {
  test("interactive: persists authorization_url to the state row", async () => {
    const serverId = await seedOAuth2Server(tenantA, "redirect1");
    const state = "state-redirect1";
    await seedStateRow(tenantA, serverId, state);
    const provider = makeInteractiveProvider(tenantA, serverId, state);

    const authUrl = new URL(
      "https://auth.acmeauth.test/authorize?response_type=code&client_id=abc&state=opaque",
    );
    await provider.redirectToAuthorization(authUrl);

    const rows = await ctx.db
      .select({
        authorization_url: mcpOauthStates.authorization_url,
        as_issuer: mcpOauthStates.as_issuer,
      })
      .from(mcpOauthStates)
      .where(and(eq(mcpOauthStates.tenant_id, tenantA), eq(mcpOauthStates.state, state)))
      .limit(1);
    expect(rows[0]!.authorization_url).toBe(authUrl.toString());
    expect(rows[0]!.as_issuer).toBe("https://auth.acmeauth.test");
  });

  test("non-interactive: redirectToAuthorization is a NO-OP — authorization_url stays null", async () => {
    const serverId = await seedOAuth2Server(tenantA, "redirect2");
    const state = "state-redirect2";
    await seedStateRow(tenantA, serverId, state);

    const provider = makeNonInteractiveProvider(tenantA, serverId);
    const authUrl = new URL("https://auth.acmeauth.test/authorize?client_id=abc");
    await provider.redirectToAuthorization(authUrl);

    const rows = await ctx.db
      .select({ authorization_url: mcpOauthStates.authorization_url })
      .from(mcpOauthStates)
      .where(and(eq(mcpOauthStates.tenant_id, tenantA), eq(mcpOauthStates.state, state)))
      .limit(1);
    expect(rows[0]!.authorization_url).toBeNull();
  });
});

describe("McpDbOAuthClientProvider.discoveryState", () => {
  test("persists discovery state with the PKCE state and restores both after a callback claim", async () => {
    const serverId = await seedOAuth2Server(tenantA, "discovery-callback");
    const state = "state-discovery-callback";
    await seedStateRow(tenantA, serverId, state);
    const discovery = {
      authorizationServerUrl: FAKE_ISSUER,
      resourceMetadataUrl: `${FAKE_SERVER_URL}/.well-known/oauth-protected-resource`,
      authorizationServerMetadata: {
        issuer: FAKE_ISSUER,
        authorization_endpoint: `${FAKE_ISSUER}/authorize`,
        token_endpoint: `${FAKE_ISSUER}/token`,
        response_types_supported: ["code"],
      },
    };
    const initial = makeInteractiveProvider(tenantA, serverId, state);
    await initial.saveCodeVerifier("pkce-discovery-callback");
    await initial.saveDiscoveryState(discovery);

    const [claimed] = await ctx.db
      .delete(mcpOauthStates)
      .where(
        and(
          eq(mcpOauthStates.tenant_id, tenantA),
          eq(mcpOauthStates.connector_id, serverId),
          eq(mcpOauthStates.state, state),
        ),
      )
      .returning();
    expect(claimed).toMatchObject({
      code_verifier: "pkce-discovery-callback",
      discovery_state: discovery,
    });

    const callback = makeMcpOAuthProvider({
      db: ctx.db,
      tenant_id: tenantA,
      connector_id: serverId,
      environment: "prod",
      redirect_uri: FAKE_REDIRECT_URI,
      state,
      auth: { kind: "oauth2", issuer: FAKE_ISSUER },
      interactive: true,
      request_source: "api",
      callback_code_verifier: claimed!.code_verifier,
      callback_discovery_state: claimed!.discovery_state,
    });
    expect(await callback.codeVerifier()).toBe("pkce-discovery-callback");
    expect(await callback.discoveryState()).toEqual(discovery);
  });

  test("does not load discovery state through another connector", async () => {
    const serverA = await seedOAuth2Server(tenantA, "discovery-isolation-a");
    const serverB = await seedOAuth2Server(tenantA, "discovery-isolation-b");
    const state = "state-discovery-isolation";
    await seedStateRow(tenantA, serverA, state);
    const initial = makeInteractiveProvider(tenantA, serverA, state);
    await initial.saveDiscoveryState({ authorizationServerUrl: FAKE_ISSUER });

    const other = makeInteractiveProvider(tenantA, serverB, state);
    expect(await other.discoveryState()).toBeUndefined();
  });
});

describe("McpDbOAuthClientProvider.invalidateCredentials", () => {
  test("'tokens' scope removes the oauth2 credential row", async () => {
    const serverId = await seedOAuth2Server(tenantA, "inval1");
    const provider = makeInteractiveProvider(tenantA, serverId, "state-inval1");

    await provider.saveTokens({
      issuer: FAKE_ISSUER,
      access_token: "tok-to-remove",
      token_type: "Bearer",
    });

    const beforeRows = await ctx.db
      .select({ id: vaultItems.id })
      .from(vaultItems)
      .where(
        and(
          eq(vaultItems.tenant_id, tenantA),
          eq(vaultItems.connector_id, serverId),
          eq(vaultItems.mode, "oauth2"),
        ),
      );
    expect(beforeRows.length).toBe(1);

    await provider.invalidateCredentials("tokens");

    const afterRows = await ctx.db
      .select({ id: vaultItems.id })
      .from(vaultItems)
      .where(
        and(
          eq(vaultItems.tenant_id, tenantA),
          eq(vaultItems.connector_id, serverId),
          eq(vaultItems.mode, "oauth2"),
        ),
      );
    expect(afterRows.length).toBe(0);
  });

  test("'client' scope removes the oauth2_client credential row and clears auth_config.client_id", async () => {
    const serverId = await seedOAuth2Server(tenantA, "inval2");
    const provider = makeInteractiveProvider(tenantA, serverId, "state-inval2");

    await provider.saveClientInformation({
      issuer: FAKE_ISSUER,
      client_id: "client-to-remove",
      client_secret: "secret-to-remove",
    });

    const beforeRows = await ctx.db
      .select({ id: vaultItems.id })
      .from(vaultItems)
      .where(
        and(
          eq(vaultItems.tenant_id, tenantA),
          eq(vaultItems.connector_id, serverId),
          eq(vaultItems.mode, "oauth2_client"),
        ),
      );
    expect(beforeRows.length).toBe(1);

    await provider.invalidateCredentials("client");

    const afterRows = await ctx.db
      .select({ id: vaultItems.id })
      .from(vaultItems)
      .where(
        and(
          eq(vaultItems.tenant_id, tenantA),
          eq(vaultItems.connector_id, serverId),
          eq(vaultItems.mode, "oauth2_client"),
        ),
      );
    expect(afterRows.length).toBe(0);

    const { connectors } = await import("../../db/schema/index.ts");
    const serverRows = await ctx.db
      .select({ config: connectors.config })
      .from(connectors)
      .where(and(eq(connectors.tenant_id, tenantA), eq(connectors.id, serverId)))
      .limit(1);
    const authConfig = (serverRows[0]!.config as { mcp?: { auth?: Record<string, unknown> } }).mcp
      ?.auth;
    expect(authConfig?.client_id).toBeUndefined();
  });

  test("'verifier' scope clears code_verifier on the state row", async () => {
    const serverId = await seedOAuth2Server(tenantA, "inval3");
    const state = "state-inval3";
    await seedStateRow(tenantA, serverId, state);
    const provider = makeInteractiveProvider(tenantA, serverId, state);

    await provider.saveCodeVerifier("pkce-to-clear");
    await provider.invalidateCredentials("verifier");

    const rows = await ctx.db
      .select({ code_verifier: mcpOauthStates.code_verifier })
      .from(mcpOauthStates)
      .where(and(eq(mcpOauthStates.tenant_id, tenantA), eq(mcpOauthStates.state, state)))
      .limit(1);
    expect(rows[0]!.code_verifier).toBe("");
  });
});

describe("McpDbOAuthClientProvider tenant isolation", () => {
  test("tenant A's provider cannot read tenant B's tokens", async () => {
    const serverIdB = await seedOAuth2Server(tenantB, "isolate1");
    const providerB = makeMcpOAuthProvider({
      db: ctx.db,
      tenant_id: tenantB,
      connector_id: serverIdB,
      environment: "prod",
      redirect_uri: FAKE_REDIRECT_URI,
      state: "state-iso-b",
      auth: { kind: "oauth2", issuer: FAKE_ISSUER },
      interactive: true,
      request_source: "api",
    });
    await providerB.saveTokens({
      issuer: FAKE_ISSUER,
      access_token: "b-only-token",
      token_type: "Bearer",
    });

    const serverIdA = await seedOAuth2Server(tenantA, "isolate1");
    const providerA = makeMcpOAuthProvider({
      db: ctx.db,
      tenant_id: tenantA,
      connector_id: serverIdA,
      environment: "prod",
      redirect_uri: FAKE_REDIRECT_URI,
      state: "state-iso-a",
      auth: { kind: "oauth2", issuer: FAKE_ISSUER },
      interactive: true,
      request_source: "api",
    });

    const aTokens = await providerA.tokens();
    expect(aTokens).toBeUndefined();
  });

  test("tenant A's provider cannot read tenant B's client credentials", async () => {
    const serverIdB = await seedOAuth2Server(tenantB, "isolateclient1");
    const providerB = makeMcpOAuthProvider({
      db: ctx.db,
      tenant_id: tenantB,
      connector_id: serverIdB,
      environment: "prod",
      redirect_uri: FAKE_REDIRECT_URI,
      state: "state-iso-client-b",
      auth: { kind: "oauth2", issuer: FAKE_ISSUER },
      interactive: true,
      request_source: "api",
    });
    await providerB.saveClientInformation({ issuer: FAKE_ISSUER, client_id: "b-client-id" });

    const serverIdA = await seedOAuth2Server(tenantA, "isolateclient1");
    const providerA = makeMcpOAuthProvider({
      db: ctx.db,
      tenant_id: tenantA,
      connector_id: serverIdA,
      environment: "prod",
      redirect_uri: FAKE_REDIRECT_URI,
      state: "state-iso-client-a",
      auth: { kind: "oauth2", issuer: FAKE_ISSUER },
      interactive: true,
      request_source: "api",
    });

    const aInfo = await providerA.clientInformation();
    expect(aInfo).toBeUndefined();
  });
});

test("bug #1448: a rejected old refresh cannot invalidate its replacement", async () => {
  const serverId = await seedOAuth2Server(tenantA, "stale-refresh-invalidation");
  const interactive = makeInteractiveProvider(tenantA, serverId, "stale-refresh");
  await interactive.saveTokens({
    issuer: FAKE_ISSUER,
    access_token: "old",
    token_type: "Bearer",
    refresh_token: "old-refresh",
  });
  const stale = makeNonInteractiveProvider(tenantA, serverId);
  await withMcpCredentialObserver(undefined, async () => {
    await stale.tokens();
    await saveRefreshResponse(makeNonInteractiveProvider(tenantA, serverId), {
      issuer: FAKE_ISSUER,
      access_token: "replacement",
      token_type: "Bearer",
      refresh_token: "new-refresh",
    });
    await stale.invalidateCredentials("tokens");
  });
  expect((await interactive.tokens())?.access_token).toBe("replacement");
  const revoked = makeNonInteractiveProvider(tenantA, serverId);
  await withMcpCredentialObserver(undefined, async () => {
    await revoked.tokens();
    await revoked.invalidateCredentials("tokens");
  });
  expect(await interactive.tokens()).toBeUndefined();
});

for (const scope of ["tokens", "all"] as const) {
  test(`bug #1448: '${scope}' invalidation preserves credentials observed in another environment`, async () => {
    const serverId = await seedOAuth2Server(tenantA, `environment-invalidation-${scope}`);
    const prod = makeInteractiveProvider(tenantA, serverId, `environment-prod-${scope}`);
    const dev = makeMcpOAuthProvider({
      db: ctx.db,
      tenant_id: tenantA,
      connector_id: serverId,
      environment: "dev",
      redirect_uri: FAKE_REDIRECT_URI,
      state: `environment-dev-${scope}`,
      auth: { kind: "oauth2", issuer: FAKE_ISSUER },
      interactive: true,
      request_source: "api",
    });
    await prod.saveTokens({
      issuer: FAKE_ISSUER,
      access_token: "prod-token",
      token_type: "Bearer",
    });
    await dev.saveTokens({
      issuer: FAKE_ISSUER,
      access_token: "dev-token",
      token_type: "Bearer",
    });

    await withMcpCredentialObserver(undefined, async () => {
      expect((await dev.tokens())?.access_token).toBe("dev-token");
      await prod.invalidateCredentials(scope);
    });
    expect((await dev.tokens())?.access_token).toBe("dev-token");
    expect((await prod.tokens())?.access_token).toBe("prod-token");

    await withMcpCredentialObserver(undefined, async () => {
      await prod.tokens();
      await prod.invalidateCredentials(scope);
    });
    expect(await prod.tokens()).toBeUndefined();
    expect((await dev.tokens())?.access_token).toBe("dev-token");
  });
}
