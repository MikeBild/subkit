import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _resetConfigForTests, loadConfig, setConfigKey } from "../../config/loader.ts";
import type { Executor } from "../../db/client.ts";
import { _withEgressTenantOriginForTests } from "../egress-guard.ts";
import { connectorLocalScope } from "../local-egress.ts";
import { discoverConnectorEndpoints } from "./index.ts";
import { openApiDirectStrategy } from "./openapi-direct.ts";

let directory: string;
let server: ReturnType<typeof Bun.serve>;
let origin: string;
let requests: string[];

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), "openapi-local-scope-"));
  _resetConfigForTests();
  await loadConfig({
    env: { DATABASE_URL: "postgres://fixture", NODE_ENV: "test" },
    configPathOverride: join(directory, "subkit.config.json"),
  });
  requests = [];
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      requests.push(path);
      if (path === "/redirect") {
        return Response.redirect(`http://127.0.0.1:${server.port}/openapi.json`);
      }
      return Response.json({
        openapi: "3.0.3",
        info: { title: "Local connector", version: "1" },
        paths: { "/items": { get: { responses: { "200": { description: "OK" } } } } },
      });
    },
  });
  origin = `http://localhost:${server.port}`;
});

afterEach(() => {
  server?.stop(true);
  _resetConfigForTests();
  rmSync(directory, { recursive: true, force: true });
});

function discover(
  tenantOrigin: "self_hosted" | "self_service",
  scope?: string,
  path = "/openapi.json",
) {
  const localScope = scope ? connectorLocalScope({ base_url: scope }) : undefined;
  return _withEgressTenantOriginForTests(
    async () => tenantOrigin,
    () =>
      discoverConnectorEndpoints({
        tenant_id: "local-discovery-fixture",
        exec: {} as Executor,
        base_url: `${origin}${path}`,
        ...(localScope ? { local_mcp: localScope } : {}),
        strategies: [openApiDirectStrategy],
      }),
  );
}

for (const mode of ["strict", "permissive"] as const) {
  test(`bug #1056: saved local OpenAPI connector parses its own origin in ${mode} mode`, async () => {
    await setConfigKey("egress.mode", mode, { force: true });
    const result = await discover("self_hosted", `${origin}/api`);
    expect(result.strategy).toBe("openapi-direct");
    expect(result.title).toBe("Local connector");
    expect(result.endpoints.map(({ method, path }) => ({ method, path }))).toEqual([
      { method: "GET", path: "/items" },
    ]);
    expect(requests).toEqual(["/openapi.json"]);
  });

  test(`bare localhost discovery stays blocked in ${mode} mode`, async () => {
    await setConfigKey("egress.mode", mode, { force: true });
    await expect(discover("self_hosted")).rejects.toThrow("private_ip_blocked");
    expect(requests).toEqual([]);
  });

  test(`hosted scope cannot permit localhost in ${mode} mode`, async () => {
    await setConfigKey("egress.mode", mode, { force: true });
    await expect(discover("self_service", origin)).rejects.toThrow("private_ip_blocked");
    expect(requests).toEqual([]);
  });

  test(`another connector port cannot permit localhost in ${mode} mode`, async () => {
    await setConfigKey("egress.mode", mode, { force: true });
    await expect(discover("self_hosted", "http://localhost:1/api")).rejects.toThrow();
    expect(requests).toEqual([]);
  });
}

test("local-server deny setting still blocks a saved local OpenAPI connector", async () => {
  await setConfigKey("connectors.local_servers", "deny", { force: true });
  await expect(discover("self_hosted", origin)).rejects.toThrow("private_ip_blocked");
  expect(requests).toEqual([]);
});

test("strict discovery cannot redirect to a different local hostname", async () => {
  await setConfigKey("egress.mode", "strict", { force: true });
  await expect(discover("self_hosted", origin, "/redirect")).rejects.toThrow(
    "local_target_outside_connector",
  );
  expect(requests).toEqual(["/redirect"]);
});
