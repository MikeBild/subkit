import { afterAll, beforeAll, expect, test } from "bun:test";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { installCompose } from "./test-support/compose.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const journey = "qa/exploratory/container-admin-tests-stdio-connector";

// Only release retrieval and container operations are replaced. The normal entry,
// launcher initialization, override generation and Compose resolver remain real.
const release = `#!/usr/bin/env bash
set -euo pipefail
case "$1" in
  */release_pin.py)
    [[ "$2" == env ]]
    echo 'export QA_PIN_TAG='"$PROBE_TAG"' QA_PIN_COMMIT=fixture QA_PIN_ENGINE_IMAGE='"$PROBE_IMAGE"
    ;;
  qa/release.py)
    [[ "$2 $3" == "resolve-tag $PROBE_TAG" ]]
    mkdir -p "$QA_RUNTIME/evidence"
    cp docker-compose.yml "$QA_RUNTIME/evidence/docker-compose.yml"
    echo '{"product_commit":"fixture"}' > "$QA_RUNTIME/evidence/release.json"
    ;;
  *) exit 91 ;;
esac
`;

const docker = `#!/usr/bin/env bash
set -euo pipefail
if [[ "$1" == compose ]]; then
  shift
  args=()
  while (( $# )); do
    case "$1" in
      -p|-f) args+=("$1" "$2"); shift 2 ;;
      up)
        [[ "$*" == 'up -d --wait --wait-timeout 180 engine' ]]
        compose=("$REAL_COMPOSE")
        [[ "$COMPOSE_PLUGIN" == 0 ]] || compose+=(compose)
        "\${compose[@]}" "\${args[@]}" config --format json > "$PROBE_DIR/enabled.json"
        env -u SUBKIT_ALLOW_MOCK "\${compose[@]}" "\${args[@]}" config --format json > "$PROBE_DIR/disabled.json"
        exit "$PROBE_UP_STATUS" ;;
      ps) echo running-engine; exit 0 ;;
      port) exit 89 ;;
      down) exit 0 ;;
      *) exit 92 ;;
    esac
  done
fi
# No containers were started; real launcher cleanup sees an empty project.
case "$1 $2" in
  'image inspect') echo sha256:local; exit 0 ;;
  'inspect --format') echo "$PROBE_RUNNING_IMAGE"; exit 0 ;;
esac
case "$1 $2" in 'ps -aq'|'volume ls'|'network ls') exit 0 ;; esac
exit 93
`;

let compose: string;
let toolsDirectory: string;
beforeAll(async () => {
  toolsDirectory = await mkdtemp(join(tmpdir(), "qa-compose-"));
  compose = await installCompose(toolsDirectory);
}, 90_000);
afterAll(async () => {
  if (toolsDirectory) await rm(toolsDirectory, { recursive: true, force: true });
});

test("bug #1039: QA setup provides the pinned resolver without a Docker daemon", () => {
  const result = Bun.spawnSync([compose, "version", "--short"], {
    env: { ...process.env, DOCKER_HOST: "unix:///nonexistent-qa-docker.sock" },
  });
  expect(result.exitCode, result.stderr.toString()).toBe(0);
  expect(result.stdout.toString().trim()).toBe("2.39.4");
});

interface Probe {
  readonly tag: string;
  readonly image: string;
  readonly upStatus: number;
  readonly runningImage?: string;
}

async function launch(
  probe: Probe,
  verify: (dir: string, status: number, output: string) => unknown,
) {
  const dir = await mkdtemp(join(tmpdir(), "stdio-launcher-"));
  try {
    const checkout = join(dir, "repo");
    const bin = join(dir, "bin");
    await mkdir(bin);
    // A small committed checkout lets the real launcher enforce its clean-harness guard.
    for (const path of [
      journey,
      "qa/lib",
      "qa/release.py",
      "qa/release-pin.sh",
      "qa/release-public-key.pem",
      "qa/provider-suites/compose-teardown.sh",
      "docker-compose.yml",
    ]) {
      await mkdir(dirname(join(checkout, path)), { recursive: true });
      await cp(join(root, path), join(checkout, path), { recursive: true });
    }
    const init = Bun.spawnSync(
      [
        "bash",
        "-c",
        "git init -q && git add . && git -c user.name=Test -c user.email=test@example.invalid -c core.hooksPath=/dev/null commit -qm fixture",
      ],
      { cwd: checkout },
    );
    expect(init.exitCode, init.stderr.toString()).toBe(0);
    await mkdir(join(dir, "results"));
    await writeFile(join(dir, "results/reservation.json"), '{"release":{"commit":"fixture"}}');
    await writeFile(join(bin, "python3"), release, { mode: 0o755 });
    await writeFile(join(bin, "docker"), docker, { mode: 0o755 });
    const child = Bun.spawn(["bash", `${journey}/local.sh`, join(dir, "results")], {
      cwd: checkout,
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        PROBE_DIR: dir,
        QA_RUNTIME_PARENT: dir,
        REAL_COMPOSE: compose,
        COMPOSE_PLUGIN: "0",
        DOCKER_HOST: "unix:///nonexistent-qa-docker.sock",
        SUBKIT_ALLOW_MOCK: "0",
        PROBE_TAG: probe.tag,
        PROBE_IMAGE: probe.image,
        PROBE_UP_STATUS: String(probe.upStatus),
        PROBE_RUNNING_IMAGE: probe.runningImage ?? "",
        QA_RELEASE: JSON.stringify({ subject: "main", engine_image: probe.image }),
      },
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stdout, stderr, status] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    await verify(dir, status, stdout + stderr);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test(
  "bug #1039: normal stdio launcher resolves the Engine mock opt-in only for its Compose start",
  () =>
    launch(
      { tag: "fixture", image: `fixture@sha256:${"a".repeat(64)}`, upStatus: 88 },
      async (dir, status, output) => {
        expect(status, output).toBe(88);
        const enabled = JSON.parse(await readFile(join(dir, "enabled.json"), "utf8"));
        const disabled = JSON.parse(await readFile(join(dir, "disabled.json"), "utf8"));
        expect(enabled.services.engine.environment.SUBKIT_ALLOW_MOCK).toBe("1");
        expect(disabled.services.engine.environment.SUBKIT_ALLOW_MOCK ?? null).toBeNull();
        expect(enabled.services.engine.environment.NODE_ENV).toBe("production");
      },
    ),
  15_000,
);

const main = { tag: "v1.2.3-main.0123456789ab", image: "subkit-qa-subject:main-0123456789ab" };

test(
  "bug #1830: the stdio launcher starts the locally built image of a main subject",
  () =>
    launch({ ...main, upStatus: 0, runningImage: "sha256:local" }, (_, status, output) =>
      expect(status, output).toBe(89),
    ),
  15_000,
);

test(
  "bug #1830: the stdio launcher refuses a container that does not run the main image",
  () =>
    launch({ ...main, upStatus: 0, runningImage: "sha256:other" }, (_, status, output) =>
      expect(status, output).toBe(1),
    ),
  15_000,
);

test(
  "bug #1830: a release without an image digest is still refused",
  () =>
    launch({ tag: "fixture", image: "fixture:latest", upStatus: 88 }, (_, status, output) =>
      expect(status, output).toBe(1),
    ),
  15_000,
);
