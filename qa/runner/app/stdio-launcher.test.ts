import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const journeys = {
  journey: "second-admin-confirms-stdio-mcp-command-on-multi-user-engine",
  "skill-catalog": "mcp-skill-catalog-b",
};

for (const mode of [
  "journey",
  "skill-catalog",
  "shared",
  "shared-ambient",
  "mock-provider",
] as const) {
  test(`bug #1051: ${mode} forwards only an explicit journey mock opt-in`, async () => {
    const journey = mode === "journey" || mode === "skill-catalog" ? journeys[mode] : undefined;
    const dir = await mkdtemp(join(tmpdir(), "stdio-launcher-"));
    const binary =
      // biome-ignore lint/suspicious/noTemplateCurlyInString: shell parameter expansion
      '#!/bin/sh\nprintf "%s %s %s %s\\n" "$SUBKIT_DEPLOYMENT_MODE" "$NODE_ENV" "${SUBKIT_ALLOW_MOCK-unset}" "${LLM_PROVIDER-unset}"\n';
    try {
      await mkdir(join(dir, "results"));
      await writeFile(join(dir, "probe"), binary);
      const cache = join(dir, "cache");
      await mkdir(cache);
      if (!journey) {
        await writeFile(join(cache, "engine_linux_x64"), mode === "shared" ? binary : "stale");
      }
      await writeFile(
        join(dir, "results/release.json"),
        JSON.stringify({
          asset_digests: { engine_linux_x64: createHash("sha256").update(binary).digest("hex") },
        }),
      );
      const script = `
set -euo pipefail
source qa/lib/launcher.sh
export QA_RUNTIME="$PROBE_DIR" QA_RESULTS="$PROBE_DIR/results"
QA_PIN_ENGINE_IMAGE=synthetic QA_PIN_TAG=synthetic QA_PIN_COMMIT=synthetic
QA_LAUNCHER_PROJECT=synthetic QA_LAUNCHER_COMPOSE=()
SUBKIT_BOOTSTRAP_KEY=synthetic MASTER_KEY=synthetic
qa_database_up() { QA_DATABASE_MODE=external; QA_DATABASE_URL=postgres://synthetic; }
qa_object_store_up() { QA_OBJECT_STORAGE_MODE=external; QA_OBJECT_STORAGE_ENV=(OBJECT_STORAGE_BACKEND=s3); }
curl() {
  if [[ "$1" == -fsSL ]]; then
    [[ "$EXPECT_CACHED" == 0 ]] || return 1
    cp "$PROBE_DIR/probe" "$QA_RUNTIME/engine_linux_x64";
  else wait "$QA_ENGINE_PID"; fi
}
qa_launcher_begin() { QA_JOURNEY_DIR=synthetic; }
qa_launcher_assert_release() { :; }
python3() { if [[ "$1" == -c ]]; then command python3 "$@"; fi; }
node() { :; }
source() { :; }
${journey ? `. qa/exploratory/${journey}/local.sh "$QA_RESULTS"` : mode === "mock-provider" ? 'QA_DEPLOYMENT_MODE=server qa_launcher_start_engine "" --mock-provider' : "QA_DEPLOYMENT_MODE=server qa_launcher_start_engine"}
cat "$QA_RUNTIME/engine.raw"
exec 9>&-
`;
      const env: Record<string, string | undefined> = {
        ...process.env,
        PROBE_DIR: dir,
        QA_RELEASE_CACHE: cache,
        EXPECT_CACHED: mode === "shared" ? "1" : "0",
      };
      delete env.SUBKIT_ALLOW_MOCK;
      if (mode === "shared-ambient") {
        env.SUBKIT_ALLOW_MOCK = "1";
        env.LLM_PROVIDER = "mock";
      }
      const child = Bun.spawn(["bash", "-c", script], { env, stdout: "pipe", stderr: "pipe" });
      const [stdout, stderr, status] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited,
      ]);
      expect(status, stderr).toBe(0);
      expect(stdout.trim().split("\n").at(-1)).toBe(
        `server production ${mode === "mock-provider" ? "1 mock" : journey ? "1 unset" : "unset unset"}`,
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
}
