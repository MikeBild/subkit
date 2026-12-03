import { expect, test } from "bun:test";
import { networkInterfaces } from "node:os";
import type { Db } from "../db/client.ts";
import { McpDbOAuthClientProvider } from "../mcp/client/oauth-provider.ts";
import { runWithTestEnv } from "../test-helpers/determinism/env.ts";
import { executePlannedHttpRequest } from "./drivers/http.ts";
import { _withEgressTenantOriginForTests } from "./egress-guard.ts";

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
                    auth: { type: "oauth2" },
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
