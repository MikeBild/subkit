import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// A stale credential in the launcher must fail even when Compose initialization succeeds.
for (const legacy of [false, true]) {
  test(`bug #1007: launcher uses ${legacy ? "legacy fallback" : "fresh volume credential"}`, () => {
    const runtime = mkdtempSync(join(tmpdir(), "qa-store-"));
    try {
      const result = spawnSync(
        "bash",
        [
          "-euo",
          "pipefail",
          "-c",
          `
        source "$1/qa/lib/object-store.sh"
        compose_fixture() {
          case "$*" in
            "up -d --wait --wait-timeout 180 object-store"|"run --rm --no-deps object-store-init") return 0 ;;
            "port object-store 9000") printf '127.0.0.1:19000' ;;
            "exec -T object-store cat /data/.subkit/s3.json")
              if [[ "$LEGACY" == true ]]; then return 1; fi
              printf '%s' '{"identities":[{"name":"subkit","credentials":[{"accessKey":"subkit","secretKey":"fresh-volume-secret"}],"actions":["Admin","Read","Write"]}]}'
              ;;
            *) return 99 ;;
          esac
        }
        # The launcher appends a ports file to its compose argv.
        compose() { shift 2; compose_fixture "$@"; }
        QA_LAUNCHER_COMPOSE=(compose)
        qa_object_store_up "$QA_RUNTIME"
        env -i "\${QA_OBJECT_STORAGE_ENV[@]}" /bin/sh -c 'printf "%s" "$OBJECT_STORAGE_SECRET_ACCESS_KEY"'
      `,
          "test",
          resolve("."),
        ],
        {
          encoding: "utf8",
          env: { PATH: process.env.PATH, QA_RUNTIME: runtime, LEGACY: String(legacy) },
        },
      );
      expect(result.status).toBe(0);
      expect(result.stderr).toBe("");
      expect(result.stdout).toBe(legacy ? "subkit-object-local-only" : "fresh-volume-secret");
    } finally {
      rmSync(runtime, { recursive: true, force: true });
    }
  });
}

for (const [document, expected] of [
  [
    '{"identities":[{"credentials":[{"secretKey":"space $ and quote\u0027 secret"}]}]}',
    "space $ and quote' secret",
  ],
  ["{}", "subkit-object-local-only"],
  ["not-json", "subkit-object-local-only"],
]) {
  test(`bug #1007: compose credential lookup handles ${document}`, () => {
    const result = spawnSync(
      "bash",
      [
        "-euo",
        "pipefail",
        "-c",
        `
      source qa/lib/compose-object-store-secret.sh
      compose() {
        [[ "$1" == 'project with spaces' ]] || return 99
        shift
        [[ "$*" == 'exec -T object-store cat /data/.subkit/s3.json' ]] || return 99
        printf '%s' "$DOCUMENT"
      }
      qa_compose_object_store_secret compose 'project with spaces'
    `,
      ],
      { encoding: "utf8", env: { PATH: process.env.PATH, DOCUMENT: document } },
    );
    expect(result.status).toBe(0);
    expect(result.stdout.trimEnd()).toBe(expected);
  });
}
