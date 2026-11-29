import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _resetConfigForTests, loadConfig, setConfigKey } from "../config/loader.ts";
import { readSettingEntries } from "./settings-read.ts";

let directory: string;

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), "subkit-settings-read-"));
  _resetConfigForTests();
  await loadConfig({
    env: { DATABASE_URL: "postgres://x", NODE_ENV: "test" },
    configPathOverride: join(directory, "subkit.config.json"),
  });
});

afterEach(() => {
  _resetConfigForTests();
  rmSync(directory, { recursive: true, force: true });
});

test("a cloud broker client secret is masked while provider settings remain readable", async () => {
  const sentinel = "cloud-broker-client-secret-sentinel";
  await setConfigKey(
    "connectors.cloud_broker.providers.github",
    {
      client_id: "client-id",
      authorization_url: "https://authorize.example.test",
      token_url: "https://token.example.test",
      scopes: "read",
    },
    { force: true },
  );
  await setConfigKey("connectors.cloud_broker.provider_secrets.github", sentinel, { force: true });

  const entries = readSettingEntries({ kind: "engine" });
  const provider = entries.find(
    (entry) => entry.path === "connectors.cloud_broker.providers.github",
  );
  const secret = entries.find(
    (entry) => entry.path === "connectors.cloud_broker.provider_secrets.github",
  );
  expect(provider?.value).toMatchObject({ client_id: "client-id", scopes: "read" });
  expect(secret?.value).toBe("***");
  expect(JSON.stringify(entries)).not.toContain(sentinel);
});
