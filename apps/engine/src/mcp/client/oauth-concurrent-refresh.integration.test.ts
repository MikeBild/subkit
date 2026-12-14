import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig, setConfigKey } from "../../config/loader.ts";
import { insertMcpOAuthState } from "../../connectors/oauth-states.ts";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";
import { seedTenant } from "../../test-helpers/seed.ts";
import { now } from "../../utils/clock.ts";
import { withMcpCredentialObserver } from "./credential-observation.ts";
import { makeMcpOAuthProvider } from "./oauth-provider.ts";
import { sdkAuth } from "./sdk-auth.ts";
import { seedMcpConnector } from "./test-fixtures.ts";

let ctx: TestDb;
const configDir = mkdtempSync(join(tmpdir(), "local-oauth-"));
beforeAll(async () => {
  ctx = await createTestDb("local-issuer-1027");
  await loadConfig({
    env: { DATABASE_URL: ctx.url, NODE_ENV: "test" },
    configPathOverride: join(configDir, "config.json"),
  });
  await setConfigKey("server.public_base_url", "", { force: true });
});
afterAll(async () => {
  await ctx?.cleanup();
  rmSync(configDir, { recursive: true, force: true });
});

test("bug #1448: concurrent local MCP renewals keep the rotated credential", async () => {
  const grants: string[] = [];
  const redeemed = new Set<string>();
  const issuer = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request): Promise<Response> {
      const url = new URL(request.url);
      const origin = issuer.url.origin;
      if (url.pathname.startsWith("/.well-known/"))
        return Response.json({
          issuer: origin,
          authorization_endpoint: `${origin}/authorize`,
          token_endpoint: `${origin}/token`,
          registration_endpoint: `${origin}/register`,
          response_types_supported: ["code"],
          code_challenge_methods_supported: ["S256"],
          token_endpoint_auth_methods_supported: ["none"],
        });
      if (url.pathname === "/register")
        return Response.json(
          {
            client_id: "local-client",
            redirect_uris: [(await request.json()).redirect_uris[0]],
            token_endpoint_auth_method: "none",
          },
          { status: 201 },
        );
      if (url.pathname === "/token") {
        const form = new URLSearchParams(await request.text());
        grants.push(form.get("grant_type") ?? "");
        if (form.get("grant_type") === "authorization_code")
          expect(form.get("code")).toBe("synthetic-code");
        else {
          const token = form.get("refresh_token")!;
          if (redeemed.has(token))
            return Response.json({ error: "invalid_grant" }, { status: 400 });
          redeemed.add(token);
          await Bun.sleep(100);
        }
        return Response.json({
          access_token: `access-${grants.length}`,
          refresh_token: `refresh-${grants.length}`,
          token_type: "Bearer",
          expires_in: 0,
        });
      }
      return new Response(null, { status: 404 });
    },
  });
  const mcp = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request): Response {
      if (new URL(request.url).pathname.startsWith("/.well-known/oauth-protected-resource"))
        return Response.json({
          resource: `${mcp.url.origin}/mcp`,
          authorization_servers: [issuer.url.origin],
        });
      return new Response(null, { status: 401 });
    },
  });
  try {
    const tenant = await seedTenant(ctx.db, { origin: "self_hosted" });
    const serverUrl = `${mcp.url.origin}/mcp`;
    const connector = await seedMcpConnector(ctx.db, {
      tenant_id: tenant.id,
      slug: "local-issuer",
      url: serverUrl,
      auth: { kind: "oauth2" },
    });
    const state = "local-issuer-state";
    const redirect_uri = "http://localhost:3000/v1/connectors/mcp/oauth/callback";
    await insertMcpOAuthState(ctx.db, {
      tenant_id: tenant.id,
      connector_id: connector.id,
      state,
      redirect_uri,
      code_verifier: "",
      expires_at: new Date(now() + 600_000),
    });
    const provider = (interactive: boolean) =>
      makeMcpOAuthProvider({
        db: ctx.db,
        tenant_id: tenant.id,
        connector_id: connector.id,
        environment: "prod",
        redirect_uri,
        state,
        auth: { kind: "oauth2" },
        interactive,
        request_source: "api",
        local_mcp: { origin: serverUrl },
      });
    const first = provider(true);
    expect(await sdkAuth(first, { serverUrl, fetchFn: first.fetch })).toBe("REDIRECT");
    const callback = provider(true);
    expect(
      await sdkAuth(callback, {
        serverUrl,
        authorizationCode: "synthetic-code",
        fetchFn: callback.fetch,
      }),
    ).toBe("AUTHORIZED");
    expect((await callback.tokens())?.access_token).toBe("access-1");
    const renewals = [provider(false), provider(false)];
    const results = await Promise.all(
      renewals.map((renewal) =>
        withMcpCredentialObserver(undefined, () =>
          sdkAuth(renewal, { serverUrl, fetchFn: renewal.fetch }),
        ),
      ),
    );
    expect(results).toEqual(["AUTHORIZED", "AUTHORIZED"]);
    expect((await callback.tokens())?.access_token).toBe("access-2");
    const renewal = provider(false);
    expect(
      await withMcpCredentialObserver(undefined, () =>
        sdkAuth(renewal, { serverUrl, fetchFn: renewal.fetch }),
      ),
    ).toBe("AUTHORIZED");
    expect((await renewal.tokens())?.access_token).toBe("access-3");
    expect(grants).toEqual(["authorization_code", "refresh_token", "refresh_token"]);
  } finally {
    await mcp.stop(true);
    await issuer.stop(true);
  }
});
