import { afterAll, beforeAll, expect, test } from "bun:test";
import { setConfigKey } from "../../../config/loader.ts";
import { getCredentialForConnector } from "../../../credentials/service.ts";
import { __resetMcpClientPoolForTests } from "../../../mcp/client/pool.ts";
import { seedMcpConnector } from "../../../mcp/client/test-fixtures.ts";
import { createHttpTestServer, type HttpTestServer } from "../../tests/setup.ts";

let server: HttpTestServer;
beforeAll(async () => {
  server = await createHttpTestServer("oauth-callback-iss");
  await setConfigKey("server.public_base_url", "", { force: true });
});
afterAll(async () => {
  await __resetMcpClientPoolForTests();
  await server?.cleanup();
});

type TokenRequest = Record<string, string | null>;

async function withIssAdvertisingServers(
  run: (ctx: {
    issuerOrigin: string;
    mcpUrl: string;
    tokenRequests: TokenRequest[];
  }) => Promise<void>,
): Promise<void> {
  const tokenRequests: TokenRequest[] = [];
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
          scopes_supported: ["read", "write"],
          response_types_supported: ["code"],
          code_challenge_methods_supported: ["S256"],
          token_endpoint_auth_methods_supported: [
            "client_secret_basic",
            "client_secret_post",
            "none",
          ],
          authorization_response_iss_parameter_supported: true,
        });
      if (url.pathname === "/register") {
        const body = await request.json();
        return Response.json(
          {
            client_id: "public-client",
            redirect_uris: body.redirect_uris,
            token_endpoint_auth_method: body.token_endpoint_auth_method,
          },
          { status: 201 },
        );
      }
      if (url.pathname === "/token") {
        const form = new URLSearchParams(await request.text());
        tokenRequests.push({
          grant_type: form.get("grant_type"),
          code: form.get("code"),
          client_id: form.get("client_id"),
          code_verifier: form.get("code_verifier"),
          redirect_uri: form.get("redirect_uri"),
          resource: form.get("resource"),
          authorization: request.headers.get("authorization"),
        });
        return Response.json({
          access_token: "access-1",
          refresh_token: "refresh-1",
          token_type: "Bearer",
          expires_in: 3600,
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
          scopes_supported: ["read", "write"],
        });
      return new Response(null, {
        status: 401,
        headers: {
          "www-authenticate": `Bearer resource_metadata="${mcp.url.origin}/.well-known/oauth-protected-resource/mcp"`,
        },
      });
    },
  });
  try {
    await run({ issuerOrigin: issuer.url.origin, mcpUrl: `${mcp.url.origin}/mcp`, tokenRequests });
  } finally {
    await __resetMcpClientPoolForTests();
    await mcp.stop(true);
    await issuer.stop(true);
  }
}

async function startSignIn(slug: string, mcpUrl: string): Promise<{ id: string; back: URL }> {
  const connector = await seedMcpConnector(server.db, {
    tenant_id: server.tenantId,
    slug,
    url: mcpUrl,
    environment: "dev",
    auth: { kind: "oauth2" },
  });
  const started = await fetch(`${server.baseUrl}/v1/connectors/${connector.id}/mcp/authorize`, {
    method: "POST",
    headers: { Authorization: `Bearer ${server.apiKey}` },
  });
  expect(started.status).toBe(200);
  const authorize = new URL((await started.json()).authorization_url);
  const back = new URL(authorize.searchParams.get("redirect_uri") ?? "");
  back.searchParams.set("state", authorize.searchParams.get("state") ?? "");
  back.searchParams.set("code", "synthetic-code");
  return { id: connector.id, back };
}

async function storedAccessToken(connectorId: string): Promise<unknown> {
  const credential = await getCredentialForConnector(
    server.tenantId,
    connectorId,
    "dev",
    server.db,
  );
  return credential?.value.mode === "oauth2" ? credential.value.access_token : null;
}

test("the callback hands the authorization server's iss to the token exchange", async () => {
  await withIssAdvertisingServers(async ({ issuerOrigin, mcpUrl, tokenRequests }) => {
    const { id, back } = await startSignIn("iss-signed-in", mcpUrl);
    back.searchParams.set("iss", issuerOrigin);

    expect((await fetch(back)).status).toBe(200);

    expect(await storedAccessToken(id)).toBe("access-1");
    expect(tokenRequests).toHaveLength(1);
    const [exchange] = tokenRequests;
    expect(exchange).toMatchObject({
      grant_type: "authorization_code",
      code: "synthetic-code",
      client_id: "public-client",
      redirect_uri: back.origin + back.pathname,
      resource: mcpUrl,
      authorization: null,
    });
    expect(exchange?.code_verifier?.length ?? 0).toBeGreaterThanOrEqual(43);
  });
});

test("a callback without iss never redeems the code when the server advertises iss", async () => {
  await withIssAdvertisingServers(async ({ mcpUrl, tokenRequests }) => {
    const { id, back } = await startSignIn("iss-missing", mcpUrl);

    await fetch(back);

    expect(tokenRequests).toHaveLength(0);
    expect(await storedAccessToken(id)).toBeNull();
  });
});

test("a callback whose iss names another server never redeems the code", async () => {
  await withIssAdvertisingServers(async ({ issuerOrigin, mcpUrl, tokenRequests }) => {
    const { id, back } = await startSignIn("iss-foreign", mcpUrl);
    back.searchParams.set("iss", `${issuerOrigin}/other`);

    await fetch(back);

    expect(tokenRequests).toHaveLength(0);
    expect(await storedAccessToken(id)).toBeNull();
  });
});
