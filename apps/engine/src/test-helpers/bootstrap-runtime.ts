import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _resetConfigForTests, getConfig, loadConfig } from "../config/loader.ts";
import type { TestDb } from "../db/tests/setup.ts";
import { RuntimeConfigCoordinator } from "../runtime-config/coordinator.ts";
import { initializeRuntimeConfig } from "../runtime-config/service.ts";
import { TEST_MASTER_KEY, withTestEnv } from "./determinism/env.ts";

export async function startBootstrapTestRuntime(tdb: TestDb) {
  const directory = mkdtempSync(join(tmpdir(), "subkit-bootstrap-"));
  const env = withTestEnv({ MASTER_KEY: TEST_MASTER_KEY });
  const coordinator = new RuntimeConfigCoordinator(tdb.db, "test", "bootstrap-test-engine");
  const cleanup = async () => {
    await coordinator.stop();
    _resetConfigForTests();
    rmSync(directory, { recursive: true, force: true });
    env.restore();
  };
  try {
    _resetConfigForTests();
    await loadConfig({
      env: { DATABASE_URL: tdb.url, NODE_ENV: "test" },
      configPathOverride: join(directory, "subkit.config.json"),
    });
    await initializeRuntimeConfig(tdb.db, getConfig());
    await coordinator.start();
    return cleanup;
  } catch (error) {
    await cleanup();
    throw error;
  }
}
