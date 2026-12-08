import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// Run the real journey launcher and shared start function. Replace only release resolution,
// external processes and lifecycle setup: this regression must never need a Docker daemon.
const harness = `
set -euo pipefail
builtin source qa/lib/launcher.sh
source() { :; }
qa_launcher_begin() {
  QA_RESULTS="$2"
  QA_RUNTIME="$2"
  QA_JOURNEY_DIR="$1"
  QA_PIN_TAG=test
  QA_PIN_COMMIT=test
  QA_PIN_ENGINE_IMAGE=test-image
  QA_LAUNCHER_COMPOSE=(compose_fixture)
}
qa_launcher_assert_release() { :; }
python3() { :; }
jq() { printf '{}'; }
curl() { :; }
docker() {
  [[ "$*" == "network inspect bridge -f {{(index .IPAM.Config 0).Gateway}}" ]]
  printf '172.17.0.1'
}
compose_fixture() {
  printf '%s|%s\\n' "$*" "$(printenv SUBKIT_ALLOW_MOCK || true)" >> "$QA_RESULTS/calls"
  if [[ "$1" == port ]]; then printf '127.0.0.1:3000'; fi
}
node() {
  printf 'journey|%s\\n' "$(printenv SUBKIT_ALLOW_MOCK || true)" >> "$QA_RESULTS/calls"
}
builtin source "$1" "$2"
# A subsequent ordinary start must retain the caller's original environment.
qa_launcher_start_docker_engine
`;

for (const initial of [undefined, "0"]) {
  test(`bug #1021: only the host Docker journey opts into mock bootstrap (initial=${initial})`, () => {
    const directory = mkdtempSync(join(tmpdir(), "docker-launcher-"));
    const env = { ...process.env };
    delete env.SUBKIT_ALLOW_MOCK;
    if (initial !== undefined) env.SUBKIT_ALLOW_MOCK = initial;
    try {
      const result = spawnSync(
        "bash",
        [
          "-c",
          harness,
          "launcher-test",
          resolve(
            "qa/exploratory/docker-engine-reaches-host-through-host-docker-internal/local.sh",
          ),
          directory,
        ],
        { env, encoding: "utf8" },
      );
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      const calls = readFileSync(join(directory, "calls"), "utf8").trim().split("\n");
      const starts = calls.filter((line) => line.startsWith("up "));
      expect(starts).toEqual([
        "up -d --wait --wait-timeout 240 engine|1",
        `up -d --wait --wait-timeout 240 engine|${initial ?? ""}`,
      ]);
      expect(calls).toContain(`journey|${initial ?? ""}`);
      expect(calls).toContain(`logs --no-color --no-log-prefix engine|${initial ?? ""}`);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
}
