import { expect, test } from "bun:test";
import { createDeterministicUuidFactory } from "../test-helpers/determinism/ids.ts";
import { AiConnectionPolicy, connectionPolicyRefusal } from "./ai-connection-policy.ts";

const nextId = createDeterministicUuidFactory(4);

const gateway = {
  id: nextId(),
  kind: "openai_compatible" as const,
  base_url: "https://openrouter.ai/api/v1",
  region: "eu-west",
};
test("matches verified catalog endpoints, workspace regions and bounded URL prefixes", () => {
  for (const rule of [
    { group: "gateway" },
    { catalog_id: "openrouter" },
    { region: "eu-west" },
    { url: "https://openrouter.ai/api/*" },
  ]) {
    const policy = AiConnectionPolicy.parse({ allowlist: [rule] });
    expect(connectionPolicyRefusal(policy, gateway)).toBeNull();
  }
  for (const url of ["https://openrouter.ai.evil.test/api/v1", "https://openrouter.ai/apix/v1"]) {
    expect(
      connectionPolicyRefusal(
        { allowlist: [{ url: "https://openrouter.ai/api/*" }, { group: "gateway" }] },
        { ...gateway, base_url: url },
      ),
    ).toBeTruthy();
  }
  expect(
    AiConnectionPolicy.safeParse({ allowlist: [{ url: "https://*.example.com/*" }] }).success,
  ).toBe(false);
});
test("enforces gateway and allowlist independently including an empty allowlist", () => {
  expect(connectionPolicyRefusal({}, gateway)).toBeNull();
  expect(connectionPolicyRefusal({ allowlist: [] }, gateway)).toBeTruthy();
  expect(
    connectionPolicyRefusal({ gateway_id: nextId(), allowlist: [{ region: "eu-west" }] }, gateway),
  ).toBeTruthy();
  expect(
    connectionPolicyRefusal(
      { gateway_id: gateway.id, allowlist: [{ catalog_id: "openai" }] },
      gateway,
    ),
  ).toBeTruthy();
});
