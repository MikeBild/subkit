import { afterAll, beforeAll, expect, test } from "bun:test";
import { setConfigKey } from "../../../config/loader.ts";
import {
  getCredentialForConnector,
  getOAuth2ClientCredential,
} from "../../../credentials/service.ts";
import { __resetMcpClientPoolForTests } from "../../../mcp/client/pool.ts";
import { seedMcpConnector } from "../../../mcp/client/test-fixtures.ts";
import { createHttpTestServer, type HttpTestServer } from "../../tests/setup.ts";

let server: HttpTestServer;
beforeAll(async () => {
  server = await createHttpTestServer("oauth-env-1027");
  await setConfigKey("server.public_base_url", "", { force: true });
});
afterAll(async () => {
  await __resetMcpClientPoolForTests();
  await server?.cleanup();
});
for (const environment of ["dev", "prod"] as const)
  test(`bug #1027: local OAuth sign-in, probe and inspection use ${environment} credentials`, async () => {
    const grants: string[] = [];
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
          else expect(form.get("refresh_token")).toBe("synthetic-refresh");
          return Response.json({
            access_token: `access-${grants.length}`,
            refresh_token: "synthetic-refresh",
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
      async fetch(request): Promise<Response> {
        if (new URL(request.url).pathname.startsWith("/.well-known/oauth-protected-resource"))
          return Response.json({
            resource: `${mcp.url.origin}/mcp`,
            authorization_servers: [issuer.url.origin],
          });
        if (request.headers.get("authorization") !== "Bearer access-1")
          return new Response(null, {
            status: 401,
            headers: {
              "www-authenticate": `Bearer resource_metadata="${mcp.url.origin}/.well-known/oauth-protected-resource"`,
            },
          });
        if (request.method !== "POST") return new Response(null, { status: 405 });
        const body = await request.json();
        if (body.id === undefined) return new Response(null, { status: 202 });
        const result =
          body.method === "initialize"
            ? {
                protocolVersion: "2025-03-26",
                capabilities: { tools: {} },
                serverInfo: { name: "local-test", version: "1" },
              }
            : body.method === "tools/list"
              ? { tools: [{ name: "echo", inputSchema: { type: "object" } }] }
              : null;
        return Response.json(
          result
            ? { jsonrpc: "2.0", id: body.id, result }
            : { jsonrpc: "2.0", id: body.id, error: { code: -32601, message: "Method not found" } },
        );
      },
    });

    try {
      const connector = await seedMcpConnector(server.db, {
        tenant_id: server.tenantId,
        slug: `local-${environment}`,
        url: `${mcp.url.origin}/mcp`,
        environment,
        auth: { kind: "oauth2" },
      });
      const headers = { Authorization: `Bearer ${server.apiKey}` };
      const started = await fetch(`${server.baseUrl}/v1/connectors/${connector.id}/mcp/authorize`, {
        method: "POST",
        headers,
      });
      expect(started.status).toBe(200);
      const flow = await started.json();
      const authorize = new URL(flow.authorization_url);
      const back = new URL(authorize.searchParams.get("redirect_uri")!);
      back.searchParams.set("state", authorize.searchParams.get("state")!);
      back.searchParams.set("code", "synthetic-code");
      back.searchParams.set("iss", issuer.url.origin);
      expect((await fetch(back)).status).toBe(200);
      const probe = await fetch(`${server.baseUrl}/v1/connectors/${connector.id}/test`, {
        method: "POST",
        headers,
      });
      expect(await probe.json()).toMatchObject({ ok: true });
      const inspect = await fetch(`${server.baseUrl}/v1/connectors/${connector.id}/mcp/inspect`, {
        method: "POST",
        headers,
      });
      expect(inspect.status).toBe(200);
      expect((await inspect.json()).tools.map((t: { name: string }) => t.name)).toEqual(["echo"]);
      expect(
        (await getCredentialForConnector(server.tenantId, connector.id, environment, server.db))
          ?.value,
      ).toMatchObject({ access_token: "access-1" });
      expect(
        await getOAuth2ClientCredential(server.tenantId, connector.id, environment, server.db),
      ).not.toBeNull();
      const other = environment === "dev" ? "prod" : "dev";
      expect(
        await getCredentialForConnector(server.tenantId, connector.id, other, server.db),
      ).toBeNull();
      expect(
        await getOAuth2ClientCredential(server.tenantId, connector.id, other, server.db),
      ).toBeNull();
      expect(grants).toEqual(["authorization_code"]);
    } finally {
      await __resetMcpClientPoolForTests();
      await mcp.stop(true);
      await issuer.stop(true);
    }
  });
