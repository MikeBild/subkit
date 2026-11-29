import { describe, expect, test } from "bun:test";
import { webcrypto } from "node:crypto";
import type { Db } from "../db/client.ts";
import {
  type BrokerRegistrationError,
  brokerProviderSlugs,
  decryptBrokerEnvelope,
  registerBrokerInstance,
} from "./broker.ts";
import { encryptBrokerDelivery } from "./cloud-broker.ts";

describe("cloud broker contract", () => {
  test("allows only the staged non-Google providers", () => {
    expect(brokerProviderSlugs).toEqual(["github", "slack", "notion", "linear", "hubspot"]);
    expect(brokerProviderSlugs).not.toContain("gmail");
    expect(brokerProviderSlugs).not.toContain("google-calendar");
  });

  test("refuses a non-HTTPS or path-bearing broker URL before registration", async () => {
    for (const broker_url of ["http://broker.example", "https://broker.example/v1", "not a url"])
      await expect(
        registerBrokerInstance({ db: null as unknown as Db, broker_url }),
      ).rejects.toMatchObject({
        code: "invalid_broker_url",
      } satisfies Partial<BrokerRegistrationError>);
  });

  test("uses an ECDH envelope so token plaintext never enters a delivery row", async () => {
    const recipient = await webcrypto.subtle.generateKey(
      { name: "ECDH", namedCurve: "P-256" },
      true,
      ["deriveBits"],
    );
    const public_key = await webcrypto.subtle.exportKey("jwk", recipient.publicKey);
    const private_key = await webcrypto.subtle.exportKey("jwk", recipient.privateKey);
    const delivery = await encryptBrokerDelivery({
      delivery_id: "0d488a06-80d6-4e1a-9cac-49a0eaf10df6",
      provider: "github",
      transport_public_key: public_key as { kty: "EC"; crv: "P-256"; x: string; y: string },
      token: { access_token: "canary-secret", refresh_token: "refresh-canary" },
    });
    expect(JSON.stringify(delivery)).not.toContain("canary-secret");
    await expect(
      decryptBrokerEnvelope({
        private_key,
        delivery: { delivery_id: "0d488a06-80d6-4e1a-9cac-49a0eaf10df6", ...delivery },
      }),
    ).resolves.toEqual({ access_token: "canary-secret", refresh_token: "refresh-canary" });
  });
});
