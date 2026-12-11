import { afterAll, beforeAll, expect, test } from "bun:test";
import {
  issueBrowserSession,
  signBrowserCsrf,
  verifyBrowserSession,
} from "../../../auth/browser-session.ts";
import { setConfigKey } from "../../../config/loader.ts";
import {
  getCredentialForConnector,
  getOAuth2ClientCredential,
} from "../../../credentials/service.ts";
import { createOrReuseDesktopInstallation } from "../../../identity/index.ts";
import { __resetMcpClientPoolForTests } from "../../../mcp/client/pool.ts";
import { seedMcpConnector } from "../../../mcp/client/test-fixtures.ts";
import { createDeterministicUuidFactory } from "../../../test-helpers/determinism/ids.ts";
import { now, setTestNow } from "../../../utils/clock.ts";
import {
  browserSessionHeaders,
  createHttpTestServer,
  type HttpTestServer,
} from "../../tests/setup.ts";

const nextDeviceId = createDeterministicUuidFactory(1336);
let server: HttpTestServer;
beforeAll(async () => {
  server = await createHttpTestServer("oauth-return-1336");
  await setConfigKey("server.public_base_url", "", { force: true });
});
afterAll(async () => {
  await __resetMcpClientPoolForTests();
  await server?.cleanup();
});
for (const surface of ["desktop", "hosted"] as const)
  test(`bug #1336: ${surface} sign-in returns to the saved connector with its existing session`, async () => {
    const environment = "dev";
    const grants: string[] = [];
    let rejectFirstToken = false;
    let api = server.baseUrl;
    let cockpit = "/cockpit";
    let headers: Record<string, string> = {
      ...(await browserSessionHeaders(server, server.userId)),
      "x-subkit-client": "cockpit",
    };
    if (surface === "desktop") {
      const { installation } = await createOrReuseDesktopInstallation(
        server.db,
        server.tenantId,
        server.userId,
        { device_id: nextDeviceId(), device_label: "OAuth return" },
      );
      cockpit = `/cockpit/i/${installation.id}`;
      api = `${server.baseUrl}${cockpit}/api`;
      const issued = await issueBrowserSession({
        db: server.db,
        tenantId: server.tenantId,
        userId: server.userId,
        installationId: installation.id,
        redirectTo: `${cockpit}/`,
        via: "desktop_login",
      });
      const cookie = (issued.headers.get("set-cookie") ?? "").split(";")[0]!;
      const payload = await verifyBrowserSession(
        decodeURIComponent(cookie.slice(cookie.indexOf("=") + 1)),
      );
      if (!payload) throw new Error("Missing desktop session");
      headers = {
        cookie,
        "x-subkit-csrf": await signBrowserCsrf(payload),
        "x-subkit-client": "cockpit",
      };
    }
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
        if (
          request.headers.get("authorization") !== `Bearer access-${grants.length}` ||
          (rejectFirstToken && grants.length === 1)
        )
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
        slug: `return-${surface}`,
        url: `${mcp.url.origin}/mcp`,
        environment,
        auth: { kind: "oauth2" },
      });
      const started = await fetch(`${api}/v1/connectors/${connector.id}/mcp/authorize`, {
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
      const callback = await fetch(back, { redirect: "manual" });
      const saved = await fetch(`${server.baseUrl}/v1/connectors/${connector.id}`, {
        headers: { authorization: `Bearer ${server.apiKey}` },
      });
      expect(saved.status).toBe(200);
      expect(await saved.json()).toMatchObject({
        id: connector.id,
        driver: "mcp",
        auth_type: "oauth2",
      });
      expect(callback.status).toBe(303);
      expect(callback.headers.get("location")).toBe(
        `${server.baseUrl}${cockpit}/connectors/${connector.id}?signed_in=1`,
      );
      const bootstrap = await fetch(`${api}/v1/cockpit/bootstrap`, { headers });
      expect(bootstrap.status).toBe(200);
      if (surface === "desktop") {
        const unscoped = await fetch(`${server.baseUrl}/v1/cockpit/bootstrap`, { headers });
        expect(unscoped.status).toBe(401);
      }
      const probe = await fetch(`${api}/v1/connectors/${connector.id}/test`, {
        method: "POST",
        headers,
      });
      expect(await probe.json()).toMatchObject({ ok: true });
      const inspect = await fetch(`${api}/v1/connectors/${connector.id}/mcp/inspect`, {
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
      const other = "prod";
      expect(
        await getCredentialForConnector(server.tenantId, connector.id, other, server.db),
      ).toBeNull();
      expect(
        await getOAuth2ClientCredential(server.tenantId, connector.id, other, server.db),
      ).toBeNull();
      expect(grants).toEqual(["authorization_code"]);
      rejectFirstToken = true;
      const expired = now() + 3_601_000;
      setTestNow(() => expired);
      await __resetMcpClientPoolForTests();
      const renewed = await fetch(`${api}/v1/connectors/${connector.id}/mcp/inspect`, {
        method: "POST",
        headers,
      });
      expect(renewed.status).toBe(200);
      expect((await renewed.json()).tools.map((t: { name: string }) => t.name)).toEqual(["echo"]);
      expect(grants).toEqual(["authorization_code", "refresh_token"]);
      setTestNow(null);

      expect((await fetch(back, { redirect: "manual" })).status).toBe(400);
    } finally {
      setTestNow(null);
      await __resetMcpClientPoolForTests();
      await mcp.stop(true);
      await issuer.stop(true);
    }
  });
