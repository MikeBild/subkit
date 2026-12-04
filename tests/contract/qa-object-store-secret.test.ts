import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// Catches a launcher passing the historical credential after Compose generates a new one.
function launch(identity: string | null) {
  const runtime = mkdtempSync(join(tmpdir(), "qa-object-secret-"));
  try {
    return Bun.spawnSync(
      [
        "bash",
        "-c",
        `
set -euo pipefail
source "$1/qa/lib/object-store.sh"
QA_RUNTIME=$2
QA_LAUNCHER_COMPOSE=(fixture_compose -p 'project with spaces')
fixture_compose() {
  [[ "$1" == -p && "$2" == 'project with spaces' ]] || return 90
  shift 2
  if [[ "$1" == -f ]]; then shift 2; fi
  case "$*" in
    'up -d --wait --wait-timeout 180 object-store'|'run --rm --no-deps object-store-init') ;;
    'port object-store 9000') printf '127.0.0.1:19000' ;;
    'exec -T object-store cat /data/.subkit/s3.json')
      [[ "$IDENTITY" != missing ]] || return 1
      printf '%s' "$IDENTITY" ;;
    *) return 91 ;;
  esac
}
qa_object_store_up "$QA_RUNTIME"
env -i "\${QA_OBJECT_STORAGE_ENV[@]}" bash -c 'printf "%s" "$OBJECT_STORAGE_SECRET_ACCESS_KEY"'
`,
        "fixture",
        resolve("."),
        runtime,
      ],
      {
        env: { PATH: process.env.PATH, IDENTITY: identity ?? "missing" },
      },
    );
  } finally {
    rmSync(runtime, { recursive: true, force: true });
  }
}

test("bug #1007: compose launcher passes fresh volume credentials to the engine", () => {
  const result = launch(
    JSON.stringify({
      identities: [{ credentials: [{ accessKey: "subkit", secretKey: "fresh-volume-secret" }] }],
    }),
  );
  expect(result.exitCode).toBe(0);
  expect(result.stdout.toString()).toBe("fresh-volume-secret");
});

test("compose launcher retains the legacy credential when the identity file is absent", () => {
  const result = launch(null);
  expect(result.exitCode).toBe(0);
  expect(result.stdout.toString()).toBe("subkit-object-local-only");
});

for (const identity of ["{}", "invalid json"]) {
  test(`compose launcher retains legacy fallback for unreadable identity: ${identity}`, () => {
    const result = launch(identity);
    expect(result.exitCode).toBe(0);
    expect(result.stdout.toString()).toBe("subkit-object-local-only");
  });
}

test("compose launcher preserves credential shell metacharacters as data", () => {
  const secret = "spaces $dollar 'quote' ; & /";
  const result = launch(
    JSON.stringify({ identities: [{ credentials: [{ accessKey: "subkit", secretKey: secret }] }] }),
  );
  expect(result.exitCode).toBe(0);
  expect(result.stdout.toString()).toBe(secret);
});
