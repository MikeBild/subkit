import { expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const FAKE_DOCKER = `#!/usr/bin/env bash
if [[ "$1" == run ]]; then
  printf '%s\\n' "$@" > "$PROBE_DIR/docker-run.args"
  echo synthetic-container
  exit 0
fi
if [[ "$1" == network && "$2" == inspect ]]; then echo 172.17.0.1; exit 0; fi
for arg in "$@"; do
  case "$arg" in
    up) printf '%s\\n' "\${SUBKIT_ALLOW_MOCK-unset}" >> "$PROBE_DIR/compose-up.env"; exit 0 ;;
    port) echo 127.0.0.1:43123; exit 0 ;;
  esac
done
exit 0
`;

const STUBS = `
set -euo pipefail
source qa/lib/launcher.sh
export QA_RUNTIME="$PROBE_DIR/runtime" QA_RESULTS="$PROBE_DIR/results"
QA_PIN_ENGINE_IMAGE=synthetic/engine@sha256:0123 QA_PIN_TAG=synthetic QA_PIN_COMMIT=synthetic
QA_LAUNCHER_PROJECT=synthetic
QA_LAUNCHER_COMPOSE=(docker compose -p synthetic -f "$QA_RUNTIME/docker-compose.yml")
SUBKIT_BOOTSTRAP_KEY=synthetic MASTER_KEY=synthetic
qa_launcher_begin() { QA_JOURNEY_DIR="$PWD/$1"; }
qa_launcher_assert_release() { :; }
curl() { :; }
python3() { :; }
source() { :; }
`;

async function probe(script: string, ambient: boolean) {
  const dir = await mkdtemp(join(tmpdir(), "docker-mock-launcher-"));
  try {
    const bin = join(dir, "bin");
    await mkdir(bin);
    await mkdir(join(dir, "runtime"));
    await mkdir(join(dir, "results"));
    await writeFile(join(bin, "docker"), FAKE_DOCKER);
    await writeFile(join(bin, "node"), "#!/bin/sh\nexit 0\n");
    await chmod(join(bin, "docker"), 0o755);
    await chmod(join(bin, "node"), 0o755);
    const env: Record<string, string | undefined> = {
      ...process.env,
      PROBE_DIR: dir,
      PATH: `${bin}:${process.env.PATH}`,
    };
    delete env.SUBKIT_ALLOW_MOCK;
    if (ambient) env.SUBKIT_ALLOW_MOCK = "1";
    const child = Bun.spawn(["bash", "-c", STUBS + script], {
      env,
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stderr, status] = await Promise.all([new Response(child.stderr).text(), child.exited]);
    expect(status, stderr).toBe(0);
    const read = (name: string) => readFile(join(dir, name), "utf8").catch(() => "");
    return { composeUp: await read("compose-up.env"), dockerRun: await read("docker-run.args") };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

for (const journey of [
  "docker-engine-reaches-host-through-host-docker-internal",
  "container-admin-tests-stdio-connector",
]) {
  test(`bug #1021/#1039: ${journey} starts its Compose engine with the mock opt-in`, async () => {
    const { composeUp } = await probe(
      `. qa/exploratory/${journey}/local.sh "$QA_RESULTS" "$QA_RESULTS/reservation.json"`,
      false,
    );
    expect(composeUp.trim().split("\n")).toEqual(["1"]);
  });
}

test("bug #1021: the Docker engine helper never inherits an ambient mock opt-in", async () => {
  const { composeUp } = await probe("qa_launcher_start_docker_engine", true);
  expect(composeUp.trim().split("\n")).toEqual(["unset"]);
});

test("bug #1021: the host Docker journey opts in only its own Compose start", async () => {
  const { composeUp } = await probe(
    `. qa/exploratory/docker-engine-reaches-host-through-host-docker-internal/local.sh "$QA_RESULTS" "$QA_RESULTS/reservation.json"
qa_launcher_start_docker_engine`,
    false,
  );
  expect(composeUp.trim().split("\n")).toEqual(["1", "unset"]);
});

test("bug #1021: the Docker engine helper forwards only an explicit mock opt-in", async () => {
  const { composeUp } = await probe("qa_launcher_start_docker_engine --allow-mock", false);
  expect(composeUp.trim().split("\n")).toEqual(["1"]);
});

test("Docker journeys: the attention image launch opts its mock-bootstrapped engine in", async () => {
  const { dockerRun } = await probe(
    `unset -f source
source qa/lib/attention-runtime.sh
QA_DATABASE_URL=postgres://synthetic
store_env=(OBJECT_STORAGE_ENDPOINT=http://127.0.0.1:42000)
attention_start_image 42123 > /dev/null`,
    false,
  );
  const args = dockerRun.trim().split("\n");
  expect(args.slice(0, 1)).toEqual(["run"]);
  expect(args).toContain("SUBKIT_ALLOW_MOCK=1");
});
