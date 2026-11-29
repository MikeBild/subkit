import { expect, test } from "bun:test";
import { aiConnectionEndpoint } from "./connection-transport.ts";

test("connection transport rejects proxy credentials and incomplete mTLS", () => {
  expect(() =>
    aiConnectionEndpoint({
      kind: "openai_compatible",
      baseUrl: "https://ai.example",
      key: null,
      transport: { proxy_url: "http://user:pass@proxy.example" },
    }),
  ).toThrow("credentials");
  expect(() =>
    aiConnectionEndpoint({
      kind: "openai_compatible",
      baseUrl: "https://ai.example",
      key: null,
      transport: { client_cert_secret: { name: "cert", version: 1 } },
    }),
  ).toThrow("certificate and key");
});

test("connection transport accepts Vault references without exposing them", () => {
  expect(
    aiConnectionEndpoint({
      kind: "openai_compatible",
      baseUrl: "https://ai.example",
      key: null,
      transport: {
        proxy_url: "https://proxy.example",
        ca_secret: { name: "ca", version: 1 },
        client_cert_secret: { name: "cert", version: 1 },
        client_key_secret: { name: "key", version: 1 },
      },
    })?.baseURL,
  ).toBe("https://ai.example");
});
