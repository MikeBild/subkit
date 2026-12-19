import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { setConfigKey } from "../../../config/loader.ts";
import { getOAuth2ClientCredential } from "../../../credentials/service.ts";
import type { McpAuthConfig } from "../../../mcp/client/auth-config.ts";
import { __resetMcpClientPoolForTests } from "../../../mcp/client/pool.ts";
import { getMcpConnector } from "../../../mcp/client/registry.ts";
import { seedMcpConnector } from "../../../mcp/client/test-fixtures.ts";
import { createHttpTestServer, type HttpTestServer } from "../../tests/setup.ts";

type Registration = "dynamic" | "unsupported" | "rejected";
type ResourceMetadata = "well-known" | "challenge-only" | "missing" | "foreign-resource";

interface FakeOptions {
  secretRequired?: string;
  registration: Registration;
  resourceMetadata: ResourceMetadata;
  challengeScope?: string;
}

interface Fakes {
  mcpUrl: string;
  issuer: string;
  log: string[];
  registrations: () => number;
  stop: () => void;
}

function startFakes(options: FakeOptions): Fakes {
  const log: string[] = [];
  let registrations = 0;
  const sameOrigin =
    options.resourceMetadata === "challenge-only" ||
    options.resourceMetadata === "foreign-resource";
  async function authorizationServer(request: Request, origin: string): Promise<Response> {
    const url = new URL(request.url);
    log.push(`as ${request.method} ${url.pathname}`);
    if (url.pathname.startsWith("/.well-known/"))
      return Response.json({
        issuer: origin,
        authorization_endpoint: `${origin}/authorize`,
        token_endpoint: `${origin}/token`,
        ...(options.registration === "unsupported"
          ? {}
          : { registration_endpoint: `${origin}/register` }),
        response_types_supported: ["code"],
        code_challenge_methods_supported: ["S256"],
        token_endpoint_auth_methods_supported: options.secretRequired
          ? ["client_secret_post"]
          : ["none"],
      });
    if (url.pathname === "/register") {
      registrations += 1;
      if (options.registration === "rejected")
        return Response.json(
          { error: "access_denied", error_description: "registration is closed" },
          { status: 403 },
        );
      return Response.json(
        {
          client_id: "dynamic-client",
          redirect_uris: [(await request.json()).redirect_uris[0]],
          token_endpoint_auth_method: "none",
        },
        { status: 201 },
      );
    }
    if (url.pathname === "/token") {
      const form = new URLSearchParams(await request.text());
      if (options.secretRequired && form.get("client_secret") !== options.secretRequired)
        return Response.json({ error: "invalid_client" }, { status: 401 });
      return Response.json({
        access_token: "access-1",
        refresh_token: "refresh-1",
        token_type: "Bearer",
        expires_in: 3600,
      });
    }
    return new Response(null, { status: 404 });
  }
  const as: ReturnType<typeof Bun.serve> = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: (request): Promise<Response> => authorizationServer(request, as.url.origin),
  });
  const issuerOrigin = () => (sameOrigin ? mcp.url.origin : as.url.origin);
  const mcp = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request): Promise<Response> {
      const url = new URL(request.url);
      log.push(`mcp ${request.method} ${url.pathname}`);
      const metadata = {
        resource:
          options.resourceMetadata === "foreign-resource"
            ? "https://elsewhere.example.com/mcp"
            : `${mcp.url.origin}/mcp`,
        authorization_servers: [issuerOrigin()],
      };
      if (
        sameOrigin &&
        (url.pathname.startsWith("/.well-known/oauth-authorization-server") ||
          url.pathname.startsWith("/.well-known/openid-configuration") ||
          ["/register", "/token", "/authorize"].includes(url.pathname))
      )
        return authorizationServer(request, mcp.url.origin);
      if (url.pathname.startsWith("/.well-known/oauth-protected-resource"))
        return options.resourceMetadata === "well-known" ||
          options.resourceMetadata === "foreign-resource"
          ? Response.json(metadata)
          : new Response(null, { status: 404 });
      if (url.pathname === "/custom/prm")
        return options.resourceMetadata === "challenge-only"
          ? Response.json(metadata)
          : new Response(null, { status: 404 });
      if (url.pathname !== "/mcp") return new Response(null, { status: 404 });
      const params = [
        ...(options.resourceMetadata === "challenge-only"
          ? [`resource_metadata="${mcp.url.origin}/custom/prm"`]
          : []),
        ...(options.challengeScope ? [`scope="${options.challengeScope}"`] : []),
      ];
      return new Response(null, {
        status: 401,
        headers: params.length ? { "www-authenticate": `Bearer ${params.join(", ")}` } : {},
      });
    },
  });
  return {
    mcpUrl: `${mcp.url.origin}/mcp`,
    issuer: issuerOrigin(),
    log,
    registrations: () => registrations,
    stop: () => {
      as.stop(true);
      mcp.stop(true);
    },
  };
}

let server: HttpTestServer;
let seq = 0;
let fakes: Fakes | null = null;

beforeAll(async () => {
  server = await createHttpTestServer("mcp-oauth-registration-fallback");
  await setConfigKey("server.public_base_url", "", { force: true });
});

beforeEach(async () => {
  fakes?.stop();
  fakes = null;
  await setConfigKey("server.public_base_url", "", { force: true });
});

afterAll(async () => {
  fakes?.stop();
  await setConfigKey("server.public_base_url", "", { force: true });
  await __resetMcpClientPoolForTests();
  await server?.cleanup();
});

async function seed(auth: McpAuthConfig, options: FakeOptions) {
  fakes = startFakes(options);
  seq += 1;
  const connector = await seedMcpConnector(server.db, {
    tenant_id: server.tenantId,
    slug: `registration-fallback-${seq}`,
    url: fakes.mcpUrl,
    auth,
  });
  return { connector, fakes };
}

async function authorize(connectorId: string) {
  const response = await fetch(`${server.baseUrl}/v1/connectors/${connectorId}/mcp/authorize`, {
    method: "POST",
    headers: { Authorization: `Bearer ${server.apiKey}` },
  });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

async function finishSignIn(authorizationUrl: string, issuer: string) {
  const authorizeUrl = new URL(authorizationUrl);
  const back = new URL(authorizeUrl.searchParams.get("redirect_uri") ?? "");
  back.searchParams.set("state", authorizeUrl.searchParams.get("state") ?? "");
  back.searchParams.set("code", "synthetic-code");
  back.searchParams.set("iss", issuer);
  return (await fetch(back)).status;
}

function errorOf(body: Record<string, unknown>): Record<string, unknown> {
  const error = body.error;
  return typeof error === "object" && error !== null ? (error as Record<string, unknown>) : body;
}

describe("MCP sign-in when dynamic client registration is unavailable", () => {
  test("an authorization server without a registration endpoint asks for a client ID", async () => {
    const { connector, fakes } = await seed(
      { kind: "oauth2" },
      { registration: "unsupported", resourceMetadata: "well-known" },
    );
    const started = await authorize(connector.id);
    expect(started.status).toBe(502);
    const error = errorOf(started.body);
    expect(error.code).toBe("mcp_registration_failed");
    expect(error.details).toEqual({ issuer: fakes.issuer });
    expect(String(error.hint)).toContain("client ID");
    expect(fakes.registrations()).toBe(0);
    expect(
      await getOAuth2ClientCredential(server.tenantId, connector.id, "prod", server.db),
    ).toBeNull();
  });

  test("a refused registration asks for a client ID", async () => {
    const { connector, fakes } = await seed(
      { kind: "oauth2" },
      { registration: "rejected", resourceMetadata: "well-known" },
    );
    const started = await authorize(connector.id);
    expect(started.status).toBe(502);
    expect(errorOf(started.body)).toMatchObject({
      code: "mcp_registration_failed",
      details: { issuer: fakes.issuer },
    });
    expect(fakes.registrations()).toBe(1);
  });

  test("a discovery failure is not reported as a registration failure", async () => {
    const { connector, fakes } = await seed(
      { kind: "oauth2" },
      { registration: "dynamic", resourceMetadata: "missing" },
    );
    fakes.stop();
    const started = await authorize(connector.id);
    expect(started.status).toBe(502);
    expect(errorOf(started.body).code).toBe("mcp_authorization_failed");
  });

  test("a protected resource for another server is not reported as a registration failure", async () => {
    const { connector, fakes } = await seed(
      { kind: "oauth2" },
      { registration: "unsupported", resourceMetadata: "foreign-resource" },
    );
    const started = await authorize(connector.id);
    expect(started.status).toBe(502);
    expect(errorOf(started.body).code).toBe("mcp_authorization_failed");
    expect(fakes.registrations()).toBe(0);
  });

  test("an entered client ID without an issuer is bound to the discovered server", async () => {
    const { connector, fakes } = await seed(
      { kind: "oauth2", client_id: "entered-client", client_id_source: "operator" },
      { registration: "unsupported", resourceMetadata: "well-known" },
    );
    const started = await authorize(connector.id);
    expect(started.status).toBe(200);
    const url = new URL(String(started.body.authorization_url));
    expect(url.origin).toBe(fakes.issuer);
    expect(url.searchParams.get("client_id")).toBe("entered-client");
    expect(fakes.registrations()).toBe(0);
    expect(await finishSignIn(url.toString(), fakes.issuer)).toBe(200);
    const client = await getOAuth2ClientCredential(
      server.tenantId,
      connector.id,
      "prod",
      server.db,
    );
    expect(client).toMatchObject({ client_id: "entered-client", issuer: fakes.issuer });
  });

  test("an entered client ID with the issuer from the error is used as is", async () => {
    const { connector, fakes } = await seed(
      { kind: "oauth2" },
      { registration: "unsupported", resourceMetadata: "well-known" },
    );
    const failed = await authorize(connector.id);
    const issuer = String((errorOf(failed.body).details as { issuer: string }).issuer);
    const current = await getMcpConnector(server.db, server.tenantId, connector.id);
    const patched = await fetch(`${server.baseUrl}/v1/connectors/${connector.id}`, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${server.apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        config: {
          mcp: {
            transport: "http",
            auth: {
              ...current?.auth,
              kind: "oauth2",
              issuer,
              client_id: "entered-client",
              client_id_source: "operator",
            },
          },
        },
      }),
    });
    expect(patched.status).toBe(200);
    const started = await authorize(connector.id);
    expect(started.status).toBe(200);
    expect(new URL(String(started.body.authorization_url)).searchParams.get("client_id")).toBe(
      "entered-client",
    );
    expect(fakes.registrations()).toBe(0);
  });

  test("a client ID left over from registration is not reused without its credential", async () => {
    const { connector, fakes } = await seed(
      { kind: "oauth2", client_id: "stale-dynamic-client" },
      { registration: "dynamic", resourceMetadata: "well-known" },
    );
    const started = await authorize(connector.id);
    expect(started.status).toBe(200);
    expect(new URL(String(started.body.authorization_url)).searchParams.get("client_id")).toBe(
      "dynamic-client",
    );
    expect(fakes.registrations()).toBe(1);
  });
});

describe("MCP sign-in with an entered client secret", () => {
  const SECRET = "entered-client-secret-value";

  async function attach(connectorId: string, body: Record<string, unknown>) {
    const response = await fetch(`${server.baseUrl}/v1/connectors/${connectorId}/credentials`, {
      method: "POST",
      headers: { Authorization: `Bearer ${server.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: response.status, text: await response.text() };
  }

  for (const resourceMetadata of ["well-known", "challenge-only"] as const) {
    test(`the secret is bound to the discovered server and signs in (${resourceMetadata})`, async () => {
      const { connector, fakes } = await seed(
        { kind: "oauth2" },
        { registration: "unsupported", resourceMetadata, secretRequired: SECRET },
      );
      const entered = {
        mode: "oauth2_client",
        client_id: "entered-client",
        client_secret: SECRET,
      };
      if (resourceMetadata === "well-known") {
        const asked = await attach(connector.id, entered);
        expect(asked.status).toBe(409);
        expect(JSON.parse(asked.text)).toMatchObject({
          code: "mcp_oauth_issuer_unconfirmed",
          details: { issuer: fakes.issuer },
        });
        expect(asked.text).not.toContain(SECRET);
        expect((await attach(connector.id, { ...entered, issuer: server.baseUrl })).status).toBe(
          409,
        );
        expect(
          await getOAuth2ClientCredential(server.tenantId, connector.id, "prod", server.db),
        ).toBeNull();
        expect(
          (await getMcpConnector(server.db, server.tenantId, connector.id))?.auth.client_id,
        ).toBeUndefined();
      }
      const saved = await attach(
        connector.id,
        resourceMetadata === "well-known" ? { ...entered, issuer: fakes.issuer } : entered,
      );
      expect(saved.status).toBe(201);
      expect(saved.text).not.toContain(SECRET);
      expect(
        await getOAuth2ClientCredential(server.tenantId, connector.id, "prod", server.db),
      ).toMatchObject({
        client_id: "entered-client",
        client_secret: SECRET,
        issuer: fakes.issuer,
      });
      const started = await authorize(connector.id);
      expect(started.status).toBe(200);
      const url = new URL(String(started.body.authorization_url));
      expect(url.searchParams.get("client_id")).toBe("entered-client");
      expect(url.toString()).not.toContain(SECRET);
      expect(await finishSignIn(url.toString(), fakes.issuer)).toBe(200);
      const shown = await fetch(`${server.baseUrl}/v1/connectors/${connector.id}`, {
        headers: { Authorization: `Bearer ${server.apiKey}` },
      });
      expect(await shown.text()).not.toContain(SECRET);
      const audit = await fetch(`${server.baseUrl}/v1/audit-log?limit=100`, {
        headers: { Authorization: `Bearer ${server.apiKey}` },
      });
      expect(audit.status).toBe(200);
      expect(await audit.text()).not.toContain(SECRET);
    });
  }

  test("an unreachable sign-in service saves neither the client ID nor the secret", async () => {
    const { connector, fakes } = await seed(
      { kind: "oauth2" },
      { registration: "unsupported", resourceMetadata: "well-known" },
    );
    fakes.stop();
    const saved = await attach(connector.id, {
      mode: "oauth2_client",
      client_id: "entered-client",
      client_secret: SECRET,
    });
    expect(saved.status).toBe(502);
    expect(saved.text).toContain("mcp_oauth_issuer_unresolved");
    expect(saved.text).not.toContain(SECRET);
    expect(
      await getOAuth2ClientCredential(server.tenantId, connector.id, "prod", server.db),
    ).toBeNull();
    expect(
      (await getMcpConnector(server.db, server.tenantId, connector.id))?.auth.client_id,
    ).toBeUndefined();
  });

  test("a client ID without its secret is refused", async () => {
    const { connector } = await seed(
      { kind: "oauth2" },
      { registration: "unsupported", resourceMetadata: "well-known" },
    );
    expect(
      (await attach(connector.id, { mode: "oauth2_client", client_id: "entered-client" })).status,
    ).toBe(400);
  });

  test("an entered client ID replaces the one SubKit registered earlier", async () => {
    const { connector } = await seed(
      { kind: "oauth2" },
      { registration: "dynamic", resourceMetadata: "well-known" },
    );
    expect((await authorize(connector.id)).status).toBe(200);
    const current = await getMcpConnector(server.db, server.tenantId, connector.id);
    const patched = await fetch(`${server.baseUrl}/v1/connectors/${connector.id}`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${server.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        config: {
          mcp: {
            transport: "http",
            auth: { ...current?.auth, client_id: "entered-client", client_id_source: "operator" },
          },
        },
      }),
    });
    expect(patched.status).toBe(200);
    const started = await authorize(connector.id);
    expect(new URL(String(started.body.authorization_url)).searchParams.get("client_id")).toBe(
      "entered-client",
    );
  });
});

describe("MCP sign-in discovery from the 401 challenge", () => {
  test("resource metadata announced only in the challenge is found", async () => {
    const { connector, fakes } = await seed(
      { kind: "oauth2" },
      { registration: "dynamic", resourceMetadata: "challenge-only" },
    );
    const started = await authorize(connector.id);
    expect(started.status).toBe(200);
    expect(new URL(String(started.body.authorization_url)).origin).toBe(fakes.issuer);
    expect(fakes.log).toContain("mcp POST /mcp");
    expect(fakes.log).toContain("mcp GET /custom/prm");
  });

  test("without the challenge the well-known metadata still works", async () => {
    const { connector, fakes } = await seed(
      { kind: "oauth2" },
      { registration: "dynamic", resourceMetadata: "well-known" },
    );
    const started = await authorize(connector.id);
    expect(started.status).toBe(200);
    expect(new URL(String(started.body.authorization_url)).origin).toBe(fakes.issuer);
  });

  test("the challenge scope is requested when none is configured", async () => {
    const { connector } = await seed(
      { kind: "oauth2" },
      { registration: "dynamic", resourceMetadata: "well-known", challengeScope: "files:read" },
    );
    const started = await authorize(connector.id);
    expect(started.status).toBe(200);
    expect(new URL(String(started.body.authorization_url)).searchParams.get("scope")).toBe(
      "files:read",
    );
  });

  test("a configured scope wins over the challenge scope", async () => {
    const { connector } = await seed(
      { kind: "oauth2", scope: "files:write" },
      { registration: "dynamic", resourceMetadata: "well-known", challengeScope: "files:read" },
    );
    const started = await authorize(connector.id);
    expect(started.status).toBe(200);
    expect(new URL(String(started.body.authorization_url)).searchParams.get("scope")).toBe(
      "files:write",
    );
  });
});

describe("MCP sign-in return address", () => {
  test("a plain HTTP address on a public host is refused before any request", async () => {
    const { connector, fakes } = await seed(
      { kind: "oauth2" },
      { registration: "dynamic", resourceMetadata: "well-known" },
    );
    await setConfigKey("server.public_base_url", "http://subkit.example.com:8080", { force: true });
    const started = await authorize(connector.id);
    expect(started.status).toBe(400);
    expect(errorOf(started.body)).toMatchObject({
      code: "mcp_redirect_uri_not_allowed",
      details: { redirect_uri: "http://subkit.example.com:8080/v1/connectors/mcp/oauth/callback" },
    });
    expect(String(errorOf(started.body).hint)).toContain("public_base_url");
    expect(fakes.log).toEqual([]);
  });

  test("a plain HTTP address in the local network keeps working", async () => {
    const { connector } = await seed(
      { kind: "oauth2" },
      { registration: "dynamic", resourceMetadata: "well-known" },
    );
    await setConfigKey("server.public_base_url", "http://192.168.1.10:8080", { force: true });
    const started = await authorize(connector.id);
    expect(started.status).toBe(200);
  });

  test("an HTTPS address is accepted", async () => {
    const { connector } = await seed(
      { kind: "oauth2" },
      { registration: "dynamic", resourceMetadata: "well-known" },
    );
    await setConfigKey("server.public_base_url", "https://subkit.example.com", { force: true });
    const started = await authorize(connector.id);
    expect(started.status).toBe(200);
    expect(new URL(String(started.body.authorization_url)).searchParams.get("redirect_uri")).toBe(
      "https://subkit.example.com/v1/connectors/mcp/oauth/callback",
    );
  });
});
