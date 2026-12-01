import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";

const cache =
  process.platform === "darwin"
    ? join(homedir(), "Library", "Caches")
    : process.platform === "win32"
      ? process.env.LOCALAPPDATA
      : process.env.XDG_CACHE_HOME || join(homedir(), ".cache");
const browsers = process.env.PLAYWRIGHT_BROWSERS_PATH ?? (cache && join(cache, "ms-playwright"));

const suites = {
  cloud: [
    "apps/engine/src/http/routes/identity/login.test.ts",
    "apps/engine/src/http/routes/identity/onboarding.test.ts",
    "apps/engine/src/http/routes/identity/onboarding-guards.test.ts",
    "apps/engine/src/identity/hosted-trial.test.ts",
    "apps/engine/src/identity/hosted-trial-model.test.ts",
    "apps/engine/src/observability/hosted-activation.test.ts",
    "tests/e2e/hosted-provider-setup.e2e.test.ts",
    "tests/e2e/hosted-gateway-settings.e2e.test.ts",
    "tests/e2e/invited-first-run.e2e.test.ts",
  ],
  pwa: [
    "apps/engine/src/http/routes/cockpit-installations.test.ts",
    "apps/cockpit/src/features/pwa/deep-link.test.ts",
  ],
  desktop: [
    "apps/desktop/src/shared/platform-capabilities.test.ts",
    "apps/desktop/src/connect/domain/first-run-flow.test.ts",
    "apps/desktop/src/connect/domain/local-flow.test.ts",
    "apps/engine/src/http/routes/identity/desktop-login.test.ts",
  ],
  selfhost: [
    "apps/engine/src/http/routes/setup.test.ts",
    "tests/e2e/self-host-browser-setup.e2e.test.ts",
  ],
  hostinger: ["tests/contract/release-manifest.test.ts"],
  cli: ["apps/subkit/src/commands/tests/init.test.ts", "tests/e2e/subkit-cli-session.e2e.test.ts"],
  clipper: [
    "apps/clipper/src/clipper.test.ts",
    "apps/clipper/src/options.test.ts",
    "apps/clipper/src/service-worker.test.ts",
    "apps/engine/src/http/routes/install-clipper.test.ts",
    "apps/engine/src/auth/oauth/clipper-oauth-flow.test.ts",
  ],
  api: ["apps/engine/src/http/routes/identity/tests/api-keys.int.test.ts"],
  mcp: ["apps/engine/src/tests/journeys/mcp-oauth-client.journey.test.ts"],
  slack: ["apps/engine/src/http/tests/slack-identity-link.test.ts"],
  google: ["apps/engine/src/chat/google/tests/adapter.test.ts"],
  telegram: ["tests/e2e/telegram-channel.e2e.test.ts"],
};

const selected = process.argv.slice(2);
if (selected.some((name) => !Object.hasOwn(suites, name))) {
  console.error(`Choose a local onboarding suite from ${Object.keys(suites).join(", ")}`);
  process.exit(2);
}
const failed: string[] = [];
for (const [channel, files] of Object.entries(suites)) {
  if (selected.length && !selected.includes(channel)) continue;
  console.log(`\nOnboarding · ${channel}`);
  const result = spawnSync("bun", ["scripts/test-files-isolated.ts", ...files], {
    stdio: "inherit",
    env: {
      SUBKIT_TEST_FILE_TIMEOUT_MS: "600000",
      ...process.env,
      ...(browsers ? { PLAYWRIGHT_BROWSERS_PATH: browsers } : {}),
    },
  });
  if (result.status !== 0) failed.push(channel);
}
console.log(
  "Live release checks (mail, native packages, VPS, stores and remote chat accounts) are recorded separately.",
);
if (failed.length) {
  console.error(`Failed onboarding suites: ${failed.join(", ")}`);
  process.exit(1);
}
