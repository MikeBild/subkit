import { afterAll, beforeAll, expect, test } from "bun:test";
import { setConfigKey } from "../../config/loader.ts";
import { discoverConnectorEndpointsTool } from "../../conversations/tools/discover-connector-endpoints.ts";
import type { ToolContext } from "../../conversations/tools/index.ts";
import { connectors } from "../../db/schema/index.ts";
import { EngineClient } from "../../engine-client/index.ts";
import { createHttpTestServer, type HttpTestServer } from "../tests/setup.ts";

let app: HttpTestServer;
let hosted: HttpTestServer;
let fixture: ReturnType<typeof Bun.serve>;
let second: ReturnType<typeof Bun.serve>;
let requests: string[] = [];
let secondRequests: string[] = [];
let redirect = false;
let connectorId: string;
let hostedConnectorId: string;

beforeAll(async () => {
  app = await createHttpTestServer("discovery-local-scope");
  hosted = await createHttpTestServer("discovery-hosted-scope", { hosted: true });
  second = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      secondRequests.push(new URL(request.url).pathname);
      return Response.json({
        openapi: "3.0.3",
        info: { title: "Second inventory", version: "1" },
        paths: {},
      });
    },
  });
  fixture = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      requests.push(new URL(request.url).pathname);
      if (redirect) return Response.redirect(`http://localhost:${second.port}/openapi.json`);
      return Response.json({
        openapi: "3.0.3",
        info: { title: "Local inventory", version: "1" },
        paths: {
          "/widgets": {
            get: { operationId: "listWidgets", responses: { "200": { description: "OK" } } },
          },
        },
      });
    },
  });
  for (const server of [app, hosted]) {
    const [saved] = await server.db
      .insert(connectors)
      .values({
        tenant_id: server.tenantId,
        slug: "local-inventory",
        display_name: "Local inventory",
        driver: "http",
        base_url: `http://localhost:${fixture.port}/openapi.json`,
      })
      .returning();
    if (!saved) throw new Error("connector fixture missing");
    if (server === app) connectorId = saved.id;
    else hostedConnectorId = saved.id;
  }
  await setConfigKey("connectors.local_servers", "allow", { force: true });
});

afterAll(async () => {
  fixture?.stop(true);
  second?.stop(true);
  await hosted?.cleanup();
  await app?.cleanup();
});

function discover(server: HttpTestServer, id: string) {
  const ctx: ToolContext = {
    db: server.db,
    tenant_id: server.tenantId,
    conversation_id: "00000000-0000-4000-8000-000000000001",
    actor_id: server.userId,
    connector_id: null,
    workflow_id: null,
    engineClient: new EngineClient({
      tenant_id: server.tenantId,
      actor_id: server.userId,
      actor_type: "user",
      db: server.db,
    }),
    getDraft: () => ({ workflow: { name: "", steps: [] } }),
    setDraft: async () => {},
  };
  return discoverConnectorEndpointsTool.execute(ctx, { connector_id: id, force_refresh: true });
}

for (const mode of ["strict", "permissive"] as const) {
  test(`bug #1056: persisted connector discovers its own permitted origin in ${mode}`, async () => {
    await setConfigKey("egress.mode", mode, { force: true });
    redirect = false;
    requests = [];
    const result = await discover(app, connectorId);
    expect(result.ok).toBe(true);
    expect(result.data).toMatchObject({
      source: "fresh",
      result: {
        strategy: "openapi-direct",
        title: "Local inventory",
        endpoints: [{ method: "GET", path: "/widgets", operation_id: "listWidgets" }],
      },
    });
    expect(requests).toEqual(["/openapi.json"]);
  });

  test(`saved connector does not authorize bare URL HTTP discovery in ${mode}`, async () => {
    await setConfigKey("egress.mode", mode, { force: true });
    requests = [];
    const response = await fetch(`${app.baseUrl}/v1/connectors/discover`, {
      method: "POST",
      headers: { authorization: `Bearer ${app.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        base_url: `http://localhost:${fixture.port}/openapi.json`,
        force_refresh: true,
      }),
    });
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ code: "discovery_unavailable" });
    expect(requests).toEqual([]);
  });

  test(`persisted hosted connector cannot authorize localhost in ${mode}`, async () => {
    await setConfigKey("egress.mode", mode, { force: true });
    requests = [];
    const result = await discover(hosted, hostedConnectorId);
    expect(result.ok).toBe(false);
    expect(requests).toEqual([]);
  });

  test(`persisted connector cannot redirect to another local origin in ${mode}`, async () => {
    await setConfigKey("egress.mode", mode, { force: true });
    redirect = true;
    requests = [];
    secondRequests = [];
    const result = await discover(app, connectorId);
    expect(result.ok).toBe(false);
    expect(requests.length).toBeGreaterThan(0);
    expect(secondRequests).toEqual([]);
    redirect = false;
  });
}
