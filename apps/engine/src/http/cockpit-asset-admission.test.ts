import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _resetConfigForTests, loadConfig } from "../config/loader.ts";
import { createDbFromUrl } from "../db/client.ts";
import { createApp } from "./server.ts";

const offlineDb = createDbFromUrl("postgres://localhost/offline").db;
let configDirectory: string;

beforeAll(async () => {
  configDirectory = mkdtempSync(join(tmpdir(), "cockpit-asset-admission-"));
  _resetConfigForTests();
  await loadConfig({
    configPathOverride: join(configDirectory, "subkit.config.json"),
    env: { DATABASE_URL: "postgres://localhost/asset_admission_fixture", NODE_ENV: "test" },
  });
});

afterAll(() => {
  _resetConfigForTests();
  rmSync(configDirectory, { recursive: true, force: true });
});

describe("bug #1454: the engine admits cold Cockpit bundle loads separately", () => {
  test("bundle reads beyond the anonymous budget are admitted and leave it intact", async () => {
    const app = createApp({ db: offlineDb });

    for (let request = 0; request < 150; request++) {
      const asset = await app.request(`http://127.0.0.1/cockpit/assets/chunk-${request}.js`);
      expect(asset.status).not.toBe(429);
    }

    for (let request = 0; request < 100; request++) {
      const other = await app.request("http://127.0.0.1/no-such-anonymous-route");
      expect(other.status).not.toBe(429);
    }
    const capped = await app.request("http://127.0.0.1/no-such-anonymous-route");
    expect(capped.status).toBe(429);
    expect(capped.headers.get("retry-after")).toBe("60");
  });

  test("the bundle asset budget stays bounded", async () => {
    const app = createApp({ db: offlineDb, rateLimit: { assets: { max: 3 } } });
    for (let request = 0; request < 3; request++) {
      expect((await app.request("http://127.0.0.1/cockpit/assets/index.js")).status).not.toBe(429);
    }
    expect((await app.request("http://127.0.0.1/cockpit/assets/index.js")).status).toBe(429);
  });
});
