import { expect, test } from "bun:test";
import type { Db } from "../db/client.ts";
import { runWithTestEnv } from "../test-helpers/determinism/env.ts";
import { _withDriverFetchForTests } from "./drivers/fetch-seam.ts";
import { executeConnectorHttpRequest, probeHttpConnector } from "./drivers/http.ts";
import { _withEgressTenantOriginForTests, assertEgressAllowedResolved } from "./egress-guard.ts";
import type { ConnectorView } from "./types.ts";

const db = {} as Db;
function connector(baseUrl: string): ConnectorView {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    tenant_id: "00000000-0000-4000-8000-000000000002",
    slug: "remote",
    display_name: "Remote fixture",
    description: null,
    description_source: "human",
    category: "",
    category_source: "human",
    driver: "http",
    environment: "dev",
    auth_type: "none",
    base_url: baseUrl,
    dsn: null,
    config: {},
    operator_quirks: {},
    template_slug: null,
    template_name: null,
    template_source: null,
    template_version: null,
    template_snapshot: null,
    self_description: {},
    created_at: new Date("2026-01-01T00:00:00Z"),
    updated_at: new Date("2026-01-01T00:00:00Z"),
    enabled: true,
    last_error: null,
    circuit_state: "closed",
    circuit_opened_at: null,
    circuit_failure_count: 0,
    circuit_threshold: 5,
    circuit_reset_ms: 30000,
    needs_reauth: false,
    auth_failed_at: null,
    auth_failed_reason: null,
    health_state: "unknown",
    health_reason: null,
    health_error_code: null,
    sunset_at: null,
    successor_uri: null,
  };
}

for (const origin of ["self_service", "self_hosted"] as const) {
  for (const operation of ["probe", "call"] as const) {
    test(`bug #1025: ${origin} ${operation} reports remote-to-local denial before dispatch`, async () => {
      const targets: string[] = [];
      const fetchImpl = Object.assign(
        async (input: Parameters<typeof fetch>[0]) => {
          targets.push(String(input));
          return new Response(null, {
            status: 302,
            headers: { location: "http://127.0.0.1/private" },
          });
        },
        { preconnect() {} },
      ) as typeof fetch;
      await runWithTestEnv({ NODE_ENV: "development" }, () =>
        _withEgressTenantOriginForTests(
          async () => origin,
          () =>
            _withDriverFetchForTests(fetchImpl, async () => {
              const params = {
                db,
                tenant_id: "fixture",
                connector: connector("http://93.184.216.34/"),
              };
              if (operation === "probe") {
                const result = await probeHttpConnector(params);
                expect(targets).toEqual(["http://93.184.216.34/"]);
                expect(result.ok).toBe(false);
                expect(result.detail).toBe("local_target_from_remote_origin: 127.0.0.1");
              } else {
                const result = executeConnectorHttpRequest({
                  ...params,
                  method: "GET",
                  path_or_url: "/",
                });
                await expect(result).rejects.toThrow("local_target_from_remote_origin: 127.0.0.1");
                expect(targets).toEqual(["http://93.184.216.34/"]);
              }
            }),
        ),
      );
    });
  }
}

for (const address of ["127.0.0.1", "::1", "::ffff:127.0.0.1"]) {
  test(`bug #1025: strict remote DNS loopback ${address} has the documented reason`, async () => {
    await expect(
      assertEgressAllowedResolved(
        "https://remote.example.test/",
        {
          mode: "strict",
          remote_origin: true,
        },
        { lookupImpl: async () => [{ address, family: address.includes(":") ? 6 : 4 }] },
      ),
    ).rejects.toThrow("local_target_from_remote_origin: remote.example.test");
  });
}

test("strict remote-origin checks still deny non-loopback private addresses", async () => {
  await expect(
    assertEgressAllowedResolved("http://10.0.0.1/", { mode: "strict", remote_origin: true }),
  ).rejects.toThrow("private_ip_blocked: 10.0.0.1");
  await expect(
    assertEgressAllowedResolved(
      "http://remote.example.test/",
      { mode: "strict", remote_origin: true },
      { lookupImpl: async () => [{ address: "10.0.0.1", family: 4 }] },
    ),
  ).rejects.toThrow("private_ip_resolved: remote.example.test");
});
