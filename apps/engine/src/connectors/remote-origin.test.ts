import { expect, test } from "bun:test";
import { networkInterfaces } from "node:os";
import type { Db } from "../db/client.ts";
import { McpDbOAuthClientProvider } from "../mcp/client/oauth-provider.ts";
import { runWithTestEnv } from "../test-helpers/determinism/env.ts";
import { _withDriverFetchForTests } from "./drivers/fetch-seam.ts";
import { executePlannedHttpRequest } from "./drivers/http.ts";
import { _withEgressLookupForTests, _withEgressTenantOriginForTests } from "./egress-guard.ts";

const db = {} as Db;
const remoteHost = Object.values(networkInterfaces())
  .flat()
  .find((address) => address?.family === "IPv4" && !address.internal)!.address;

for (const kind of ["redirect", "OAuth token"] as const) {
  test(`bug #1025: remote ${kind} cannot reach loopback in permissive mode`, async () => {
    let localHits = 0;
    let remoteHits = 0;
    const local = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch() {
        localHits++;
        return Response.json({ access_token: "unexpected", token_type: "Bearer" });
      },
    });
    // bind-wildcard-allowed: remote-origin regression binds one explicit non-loopback interface, never a wildcard.
    const remote = Bun.serve({
      hostname: remoteHost,
      port: 0,
      fetch() {
        remoteHits++;
        return new Response(null, { status: 302, headers: { location: local.url.href } });
      },
    });
    try {
      await runWithTestEnv({ NODE_ENV: "development" }, () =>
        _withEgressTenantOriginForTests(
          async () => "self_hosted",
          async () => {
            const operation =
              kind === "redirect"
                ? executePlannedHttpRequest({
                    exec: db,
                    tenant_id: "fixture",
                    method: "GET",
                    url: remote.url,
                    headers: {},
                    signal: new AbortController().signal,
                  })
                : new McpDbOAuthClientProvider({
                    db,
                    tenant_id: "fixture",
                    connector_id: "remote",
                    environment: "dev",
                    redirect_uri: "http://localhost/callback",
                    state: "state",
                    auth: { kind: "oauth2" },
                    interactive: true,
                    request_source: "api",
                  }).fetch(local.url, { method: "POST", body: "grant_type=authorization_code" });
            await expect(operation).rejects.toThrow("local_target_from_remote_origin: 127.0.0.1");
            expect(localHits).toBe(0);
            expect(remoteHits).toBe(kind === "redirect" ? 1 : 0);
          },
        ),
      );
    } finally {
      local.stop(true);
      remote.stop(true);
    }
  });
}

test("bug #1025: own local connector and non-local private redirect remain reachable", async () => {
  const local = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("local") });
  // bind-wildcard-allowed: remote-origin regression binds one explicit non-loopback interface, never a wildcard.
  const remote = Bun.serve({
    hostname: remoteHost,
    port: 0,
    fetch(request) {
      return new URL(request.url).pathname === "/"
        ? new Response(null, { status: 302, headers: { location: "/done" } })
        : new Response("remote");
    },
  });
  try {
    await runWithTestEnv({ NODE_ENV: "development" }, () =>
      _withEgressTenantOriginForTests(
        async () => "self_hosted",
        async () => {
          for (const [url, local_scope, expected] of [
            [local.url, { origin: local.url.href }, "local"],
            [remote.url, undefined, "remote"],
          ] as const) {
            const result = await executePlannedHttpRequest({
              exec: db,
              tenant_id: "fixture",
              method: "GET",
              url,
              ...(local_scope ? { local_scope } : {}),
              headers: {},
              signal: new AbortController().signal,
            });
            expect(result.status).toBe(200);
            expect(result.body).toBe(expected);
          }
        },
      ),
    );
  } finally {
    local.stop(true);
    remote.stop(true);
  }
});

test("bug #1025: remote OAuth accepts Request inputs without bypassing local-target checks", async () => {
  let transportCalls = 0;
  const echo = Object.assign(
    async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      transportCalls++;
      const received = new Request(input, init);
      expect(received.method).toBe("POST");
      expect(new URL(received.url).protocol).toBe("https:");
      return new Response(await received.text());
    },
    { preconnect() {} },
  );
  const provider = new McpDbOAuthClientProvider({
    db,
    tenant_id: "fixture",
    connector_id: "remote",
    environment: "dev",
    redirect_uri: "http://localhost/callback",
    state: "state",
    auth: { kind: "oauth2" },
    interactive: true,
    request_source: "api",
  });
  await runWithTestEnv({ NODE_ENV: "development" }, () =>
    _withEgressTenantOriginForTests(
      async () => "self_hosted",
      () =>
        _withDriverFetchForTests(echo, async () => {
          const response = await provider.fetch(
            new Request("https://93.184.216.34/resource", { method: "POST", body: "payload" }),
          );
          expect(await response.text()).toBe("payload");
          await expect(provider.fetch(new Request("http://127.0.0.1/token"))).rejects.toThrow(
            "local_target_from_remote_origin",
          );
          expect(transportCalls).toBe(1);
        }),
    ),
  );
});

test("bug #1025: remote OAuth hostname resolving to loopback is refused", async () => {
  let lookups = 0;
  const provider = new McpDbOAuthClientProvider({
    db,
    tenant_id: "fixture",
    connector_id: "remote",
    environment: "dev",
    redirect_uri: "http://localhost/callback",
    state: "state",
    auth: { kind: "oauth2" },
    interactive: true,
    request_source: "api",
  });
  await runWithTestEnv({ NODE_ENV: "development" }, () =>
    _withEgressTenantOriginForTests(
      async () => "self_hosted",
      () =>
        _withEgressLookupForTests(
          async () => {
            lookups++;
            return [{ address: "127.0.0.1", family: 4 }];
          },
          async () => {
            await expect(provider.fetch("http://remote.example.test/token")).rejects.toThrow(
              "https_required: remote.example.test",
            );
            expect(lookups).toBe(0);
            await expect(provider.fetch("https://remote.example.test/token")).rejects.toThrow(
              "local_target_from_remote_origin: remote.example.test",
            );
            expect(lookups).toBe(1);
          },
        ),
    ),
  );
});

test("bug #1025: IPv4-mapped IPv6 cannot disguise a loopback OAuth target", async () => {
  const provider = new McpDbOAuthClientProvider({
    db,
    tenant_id: "fixture",
    connector_id: "remote",
    environment: "dev",
    redirect_uri: "http://localhost/callback",
    state: "state",
    auth: { kind: "oauth2" },
    interactive: true,
    request_source: "api",
  });
  await runWithTestEnv({ NODE_ENV: "development" }, () =>
    _withEgressTenantOriginForTests(
      async () => "self_hosted",
      async () => {
        await expect(provider.fetch("http://[::ffff:127.0.0.1]:1/token")).rejects.toThrow(
          "local_target_from_remote_origin",
        );
      },
    ),
  );
});

for (const origin of ["self_service", "self_hosted"] as const) {
  test(`bug #1025: ${origin} probe and call report remote loopback denial`, async () => {
    const { _withDriverFetchForTests } = await import("./drivers/fetch-seam.ts");
    const { probeHttpConnector } = await import("./drivers/http.ts");
    const seen: string[] = [];
    const transport = Object.assign(
      async (input: Parameters<typeof fetch>[0]) => {
        seen.push(String(input));
        return new Response(null, {
          status: 302,
          headers: { location: "http://127.0.0.1/secret" },
        });
      },
      { preconnect() {} },
    ) as typeof fetch;
    await runWithTestEnv({ NODE_ENV: "development" }, () =>
      _withEgressTenantOriginForTests(
        async () => origin,
        () =>
          _withDriverFetchForTests(transport, async () => {
            const connector = {
              id: "remote",
              tenant_id: "fixture",
              slug: "remote",
              driver: "http",
              environment: "dev",
              base_url: "http://93.184.216.34",
              auth_type: "none",
              config: {},
              template_slug: null,
              template_snapshot: null,
            } as unknown as import("./types.ts").ConnectorView;
            const probe = await probeHttpConnector({ db, tenant_id: "fixture", connector });
            expect(probe.ok).toBe(false);
            expect(probe.detail).toContain("local_target_from_remote_origin");
            await expect(
              executePlannedHttpRequest({
                exec: db,
                tenant_id: "fixture",
                method: "GET",
                url: new URL("http://93.184.216.34"),
                headers: {},
                signal: new AbortController().signal,
              }),
            ).rejects.toThrow("local_target_from_remote_origin");
          }),
      ),
    );
    expect(seen).toEqual(["http://93.184.216.34/", "http://93.184.216.34/"]);
  });
}
