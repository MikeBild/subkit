import { beforeAll, expect, test } from "bun:test";
import { discoverOAuthServerInfo } from "@modelcontextprotocol/client";
import { setConfigKey } from "../../config/loader.ts";
import { _withEgressTenantOriginForTests } from "../../connectors/egress-guard.ts";
import type { Db } from "../../db/client.ts";
import { withDriverFetchForTests } from "../../test-helpers/driver-fetch.ts";
import { ensureTestConfig } from "../../test-helpers/test-config.ts";
import { makeMcpOAuthProvider } from "./oauth-provider.ts";

const issuer = "http://localhost:47811";
const metadata = {
  issuer,
  authorization_endpoint: `${issuer}/authorize`,
  token_endpoint: `${issuer}/token`,
  registration_endpoint: `${issuer}/register`,
  response_types_supported: ["code"],
};
beforeAll(async () => {
  await ensureTestConfig();
  await setConfigKey("egress.mode", "strict", { force: true });
});

for (const host of ["localhost", "127.0.0.2", "[::1]"]) {
  test(`bug #1028: ${host} discovers its advertised local issuer and reuses it on callback and refresh`, async () => {
    const resource = `http://${host}:47810/mcp/oauth`;
    const resourceMetadata = { resource, authorization_servers: [issuer] };
    const providerInput = {
      db: {} as Db,
      tenant_id: "local-tenant",
      connector_id: "local-connector",
      environment: "prod" as const,
      redirect_uri: "http://localhost:8080/v1/connectors/mcp/oauth/callback",
      state: "synthetic",
      auth: { kind: "oauth2" as const },
      interactive: false,
      request_source: "api" as const,
      local_mcp: { origin: resource },
    };
    const transport = Object.assign(
      async (input: string | URL | Request) => {
        const url = new URL(String(input));
        if (url.port === "47810") return Response.json(resourceMetadata);
        if (url.port === "47811" && url.pathname.includes(".well-known"))
          return Response.json(metadata);
        if (url.port === "47811" && url.pathname === "/token")
          return Response.json({ access_token: "renewed", token_type: "Bearer" });
        throw new Error(`unexpected dispatch: ${url}`);
      },
      { preconnect() {} },
    ) as typeof fetch;
    await _withEgressTenantOriginForTests(
      async () => "self_hosted",
      () =>
        withDriverFetchForTests(transport, async () => {
          const provider = makeMcpOAuthProvider(providerInput);
          const discovery = await discoverOAuthServerInfo(resource, { fetchFn: provider.fetch });
          expect(discovery.authorizationServerMetadata?.token_endpoint).toBe(`${issuer}/token`);
          await provider.saveDiscoveryState(discovery);
          expect(
            await (await provider.fetch(`${issuer}/token`, { method: "POST" })).json(),
          ).toMatchObject({ access_token: "renewed" });
          const callback = makeMcpOAuthProvider({
            ...providerInput,
            callback_discovery_state: discovery,
          });
          expect((await callback.fetch(`${issuer}/token`, { method: "POST" })).status).toBe(200);
          await expect(provider.fetch("http://localhost:47812/token")).rejects.toThrow(
            "local_target_outside_connector",
          );
          const fresh = makeMcpOAuthProvider(providerInput);
          await expect(fresh.fetch(`${issuer}/token`)).rejects.toThrow(
            "local_target_outside_connector",
          );
          await _withEgressTenantOriginForTests(
            async () => "self_service",
            async () => {
              await expect(callback.fetch(`${issuer}/token`)).rejects.toThrow();
            },
          );
        }),
    );
  });
}
