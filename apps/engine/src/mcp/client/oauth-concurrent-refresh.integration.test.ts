import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LATEST_PROTOCOL_VERSION } from "@modelcontextprotocol/client";
import { loadConfig, setConfigKey } from "../../config/loader.ts";
import { insertMcpOAuthState } from "../../connectors/oauth-states.ts";
import { getCredentialForConnector } from "../../credentials/service.ts";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";
import { seedTenant } from "../../test-helpers/seed.ts";
import { now } from "../../utils/clock.ts";
import { withMcpCredentialObserver } from "./credential-observation.ts";
import { makeMcpOAuthProvider } from "./oauth-provider.ts";
import { getMcpConnector } from "./registry.ts";
import { sdkAuth } from "./sdk-auth.ts";
import { openMcpSession } from "./session.ts";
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

test.each([
  "concurrent",
  "late",
  "pending save",
  "empty access token",
  "revoked HTTP 200",
  "revoked HTTP 400",
  "issuer rejected",
  "issuer pending",
])("bug #1448: local MCP renewal preserves credentials (%s)", async (scenario) => {
  const grants: string[] = [];
  const redeemed = new Set<string>();
  let expiredThrough = 0;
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
          if (scenario.startsWith("revoked HTTP"))
            return Response.json(
              { error: "invalid_grant" },
              { status: scenario === "revoked HTTP 200" ? 200 : 400 },
            );
          const token = form.get("refresh_token")!;
          if (redeemed.has(token))
            return Response.json({ error: "invalid_grant" }, { status: 400 });
          redeemed.add(token);
          await Bun.sleep(100);
        }
        return Response.json({
          access_token:
            scenario === "empty access token" && grants.length > 1 ? "" : `access-${grants.length}`,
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
    async fetch(request): Promise<Response> {
      if (new URL(request.url).pathname.startsWith("/.well-known/oauth-protected-resource"))
        return Response.json({
          resource: `${mcp.url.origin}/mcp`,
          authorization_servers: [issuer.url.origin],
        });
      const token = request.headers.get("authorization") ?? "";
      if (
        !token.startsWith("Bearer access-") ||
        Number(token.slice("Bearer access-".length)) <= expiredThrough
      )
        return new Response(null, {
          status: 401,
          headers: {
            "www-authenticate": `Bearer resource_metadata="${mcp.url.origin}/.well-known/oauth-protected-resource"`,
          },
        });
      if (request.method !== "POST") return new Response(null, { status: 405 });
      const message = await request.json();
      if (message.id === undefined) return new Response(null, { status: 202 });
      const result =
        message.method === "initialize"
          ? {
              protocolVersion: LATEST_PROTOCOL_VERSION,
              capabilities: { tools: {} },
              serverInfo: { name: "rotating-issuer-fixture", version: "1" },
            }
          : { tools: [{ name: "inspect", inputSchema: { type: "object" } }] };
      return Response.json({ jsonrpc: "2.0", id: message.id, result });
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
    const state = `local-issuer-state-${scenario}`;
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
    if (scenario.startsWith("issuer ")) {
      const original = await getCredentialForConnector(tenant.id, connector.id, "prod", ctx.db);
      const renewal = provider(false);
      const saveTokens = renewal.saveTokens.bind(renewal);
      let pendingToken: string | undefined;
      let responseReturned = false;
      renewal.saveTokens = async (tokens) => {
        return saveTokens({
          ...tokens,
          issuer:
            responseReturned && scenario === "issuer rejected"
              ? "https://different-issuer.example"
              : tokens.issuer,
        });
      };
      const result = await withMcpCredentialObserver(undefined, () =>
        sdkAuth(renewal, {
          serverUrl,
          fetchFn: async (target, init) => {
            const response = await renewal.fetch(target, init);
            if (String(target) === `${issuer.url.origin}/token`) {
              pendingToken = (await callback.tokens())?.access_token;
              responseReturned = true;
            }
            return response;
          },
        }),
      ).catch((error: unknown) => error);
      expect(pendingToken).toBe("access-1");
      if (scenario === "issuer rejected") {
        expect(result).toBeInstanceOf(Error);
        expect((result as Error).message).toBe("OAuth issuer changed during refresh");
      } else expect(result).toBe("AUTHORIZED");
      const saved = await callback.tokens();
      expect(saved?.access_token).toBe(scenario === "issuer rejected" ? "access-1" : "access-2");
      expect(saved?.refresh_token).toBe(scenario === "issuer rejected" ? "refresh-1" : "refresh-2");
      expect(saved?.issuer).toBe(issuer.url.origin);
      if (scenario === "issuer rejected") {
        const retained = await getCredentialForConnector(tenant.id, connector.id, "prod", ctx.db);
        expect(retained?.row).toEqual(original?.row);
        expect(retained?.value).toEqual(original?.value);
      }
      expect(grants).toEqual(["authorization_code", "refresh_token"]);
      return;
    }
    if (scenario === "empty access token" || scenario.startsWith("revoked HTTP")) {
      const renewal = provider(false);
      const result = await withMcpCredentialObserver(undefined, () =>
        sdkAuth(renewal, { serverUrl, fetchFn: renewal.fetch }),
      );
      if (scenario.startsWith("revoked HTTP")) {
        expect(await callback.tokens()).toBeUndefined();
      } else {
        expect((await callback.tokens())?.access_token).toBe("access-1");
        expect((await callback.tokens())?.refresh_token).toBe("refresh-1");
      }
      expect(result).toBe("REDIRECT");
      expect(grants).toEqual(["authorization_code", "refresh_token"]);
      return;
    }
    const renewals = [provider(false), provider(false)];
    const tokenReceived = Promise.withResolvers<void>();
    const secondReceived = Promise.withResolvers<void>();
    if (scenario === "pending save") {
      const save = renewals[0]!.saveTokens.bind(renewals[0]);
      renewals[0]!.saveTokens = async (tokens) => {
        tokenReceived.resolve();
        await secondReceived.promise;
        return save(tokens);
      };
    }
    const firstRenewal = withMcpCredentialObserver(undefined, () =>
      sdkAuth(renewals[0]!, { serverUrl, fetchFn: renewals[0]!.fetch }),
    );
    const secondRenewal = withMcpCredentialObserver(undefined, () =>
      sdkAuth(renewals[1]!, {
        serverUrl,
        fetchFn: async (target, init) => {
          if (scenario === "late" && String(target) === `${issuer.url.origin}/token`)
            await firstRenewal;
          if (scenario === "pending save" && String(target) === `${issuer.url.origin}/token`) {
            await tokenReceived.promise;
            try {
              return await renewals[1]!.fetch(target, init);
            } finally {
              secondReceived.resolve();
            }
          }
          return renewals[1]!.fetch(target, init);
        },
      }),
    );
    const results = await Promise.all([firstRenewal, secondRenewal]);
    expect(results).toEqual(["AUTHORIZED", "AUTHORIZED"]);
    expect((await callback.tokens())?.access_token).toBe("access-2");
    await expect(
      renewals[0]!.saveTokens({
        issuer: "https://different-issuer.example",
        access_token: "access-2",
        token_type: "Bearer",
      }),
    ).rejects.toThrow();

    const renewal = provider(false);
    expect(
      await withMcpCredentialObserver(undefined, () =>
        sdkAuth(renewal, { serverUrl, fetchFn: renewal.fetch }),
      ),
    ).toBe("AUTHORIZED");
    expect((await renewal.tokens())?.access_token).toBe("access-3");
    expect(grants).toEqual(["authorization_code", "refresh_token", "refresh_token"]);
    expiredThrough = 3;
    const row = await getMcpConnector(ctx.db, tenant.id, connector.id);
    if (!row) throw new Error("connector missing");
    const sessions = await Promise.all([
      openMcpSession(ctx.db, tenant.id, row, "prod", "api"),
      openMcpSession(ctx.db, tenant.id, row, "prod", "api"),
    ]);
    try {
      for (const session of sessions)
        expect(session.tools.map((tool) => tool.name)).toEqual(["inspect"]);
      expect(grants).toEqual([
        "authorization_code",
        "refresh_token",
        "refresh_token",
        "refresh_token",
      ]);
    } finally {
      await Promise.all(sessions.map((session) => session.client.close()));
    }
  } finally {
    await mcp.stop(true);
    await issuer.stop(true);
  }
});
