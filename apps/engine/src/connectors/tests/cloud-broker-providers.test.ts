import { expect, test } from "bun:test";
import { ConfigSchema } from "../../config/index.ts";
import { withDriverFetchForTests } from "../../test-helpers/driver-fetch.ts";
import { configuredCloudBrokerProviders } from "../cloud-broker-providers.ts";
import { getBuiltinTemplate } from "../templates.ts";

function configFor(id: "github" | "notion", tokenUrl?: string) {
  const oauth = getBuiltinTemplate(id)!.oauth!;
  const config = ConfigSchema.parse({ database: { url: "postgres://test" } });
  config.auth.hosted.enabled = true;
  config.server.public_base_url = "https://broker.example.test";
  config.connectors.cloud_broker.enabled = true;
  config.connectors.cloud_broker.providers[id] = {
    client_id: "sample-client",
    authorization_url: oauth.authorization_endpoint!,
    token_url: tokenUrl ?? oauth.token_endpoint!,
    scopes: "",
  };
  config.connectors.cloud_broker.provider_secrets[id] = "sample-secret";
  return config;
}

test("a broker app's credentials are bound to its catalog endpoints", () => {
  expect(
    configuredCloudBrokerProviders(configFor("github", "https://other.example.test/token")),
  ).toBeNull();
  const config = configFor("notion");
  config.connectors.cloud_broker.providers.notion!.authorization_url =
    "https://other.example.test/authorize";
  expect(configuredCloudBrokerProviders(config)).toBeNull();
});

test.each(["github", "notion"] as const)(
  "the %s broker uses its token protocol for exchange and refresh",
  async (id) => {
    const provider = configuredCloudBrokerProviders(configFor(id))![id]!;
    const grants: string[] = [];
    const transport = async (target: URL | string | Request, init?: RequestInit) => {
      expect(String(target)).toBe(getBuiltinTemplate(id)!.oauth!.token_endpoint!);
      expect(init?.redirect).toBe("error");
      const headers = new Headers(init?.headers);
      expect(headers.get("accept")).toBe("application/json");
      if (id === "notion") {
        expect(headers.get("authorization")).toBe(
          `Basic ${Buffer.from("sample-client:sample-secret").toString("base64")}`,
        );
        const params = JSON.parse(String(init?.body));
        expect(params.client_secret).toBeUndefined();
        grants.push(params.grant_type);
      } else {
        const params = new URLSearchParams(String(init?.body));
        expect(params.get("client_secret")).toBe("sample-secret");
        grants.push(params.get("grant_type")!);
      }
      return Response.json({ access_token: "sample-token" });
    };
    await withDriverFetchForTests(Object.assign(transport, { preconnect: () => {} }), async () => {
      await provider.exchangeCode({ provider: id, code: "sample-code" });
      await provider.refreshToken!({ provider: id, refresh_token: "sample-refresh" });
    });
    expect(grants).toEqual(["authorization_code", "refresh_token"]);
  },
);
