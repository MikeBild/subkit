import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));

test("bug #1039: container stdio launcher opts its Engine into mock responses", async () => {
  const runtime = await mkdtemp(join(tmpdir(), "stdio-launcher-"));
  try {
    // Replace release downloads and container startup at their external boundaries.
    // The launcher still builds and passes its real override to Compose.
    const child = Bun.spawn(
      [
        "bash",
        "-c",
        `
set -euo pipefail
source() {
  case "$1" in
    */qa/release-pin.sh|*/qa/lib/launcher.sh) ;;
    *) return 1 ;;
  esac
}
qa_launcher_begin() {
  QA_RUNTIME="$2"
  QA_LAUNCHER_COMPOSE=(capture_compose -f unused-base.yml)
}
python3() { [[ "$*" == "qa/release.py resolve-tag fixture" ]]; }
qa_launcher_assert_release() { [[ "$1" == fixture ]]; }
capture_compose() {
  local override=
  while (( $# )); do
    if [[ "$1" == -f ]]; then override="$2"; shift 2; else
      if [[ "$1" == up ]]; then
        cp "$override" "$QA_RUNTIME/launched.json"
        exit 0
      fi
      shift
    fi
  done
  exit 1
}
QA_PIN_TAG=fixture
QA_PIN_COMMIT=fixture
QA_PIN_ENGINE_IMAGE=fixture@sha256:unused
SUBKIT_BOOTSTRAP_KEY=fixture
builtin source qa/exploratory/container-admin-tests-stdio-connector/local.sh "$1"
`,
        "launcher-test",
        runtime,
      ],
      {
        cwd: root,
        env: { ...process.env, SUBKIT_ALLOW_MOCK: "0" },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const stderr = await new Response(child.stderr).text();
    expect({ exit: await child.exited, stderr }).toEqual({ exit: 0, stderr: "" });
    const override = JSON.parse(await readFile(join(runtime, "launched.json"), "utf8"));
    expect(override.services.engine.environment?.SUBKIT_ALLOW_MOCK).toBe("1");
  } finally {
    await rm(runtime, { recursive: true, force: true });
  }
});
