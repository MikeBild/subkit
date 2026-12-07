#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)"
suite=qa/chat-first
blocked() {
  printf 'chat-first journeys blocked: %s\n' "$1" >&2
  exit 77
}

evidence=${1:-${QA_EVIDENCE:-$PWD/.journeys/chat-first/evidence}}
mkdir -p "$evidence"
export QA_EVIDENCE
QA_EVIDENCE=$(cd "$evidence" && pwd)
export QA_RUNTIME=${QA_RUNTIME:-$(dirname "$QA_EVIDENCE")}
mkdir -p "$QA_RUNTIME"
rm -f "$QA_EVIDENCE/spec-results.json"

playwright=node_modules/.bin/playwright
[[ -x $playwright ]] || blocked "@playwright/test is not installed; run bun install"
browser=$(node -e 'process.stdout.write(require("@playwright/test").chromium.executablePath())' 2>/dev/null) ||
  blocked "@playwright/test cannot be loaded"
[[ -x $browser ]] || blocked "Chromium for @playwright/test is missing; run node_modules/.bin/playwright install chromium"
node -e 'require.resolve("axe-core/axe.min.js", { paths: [require.resolve("@storybook/addon-a11y/package.json")] })' 2>/dev/null ||
  blocked "axe-core (through @storybook/addon-a11y) is not installed; run bun install"

if [[ -z ${QA_BASE:-} ]]; then
  command -v docker >/dev/null && docker info >/dev/null 2>&1 || blocked "Docker is required to start SubKit"
  [[ -n ${SUBKIT_IMAGE:-} ]] || blocked "SUBKIT_IMAGE is not set; run through bun qa/runner/cli.ts run"
  source qa/provider-suites/compose-teardown.sh
  export QA_PROJECT=${QA_PROJECT:-subkit-chat-first}
  export SUBKIT_HOST_PORT=${SUBKIT_HOST_PORT:-3000}
  export SUBKIT_DB_PORT=${SUBKIT_DB_PORT:-5432}
  export BIND_ADDRESS=127.0.0.1 SUBKIT_ALLOW_MOCK=1
  export SUBKIT_BOOTSTRAP_KEY SUBKIT_DB_PASSWORD MASTER_KEY
  SUBKIT_BOOTSTRAP_KEY=$(openssl rand -hex 32)
  SUBKIT_DB_PASSWORD=$(openssl rand -hex 24)
  MASTER_KEY=$(openssl rand -hex 32)
  bash qa/release.sh docker-compose.yml
  compose=(docker compose -p "$QA_PROJECT" -f "$QA_RUNTIME/docker-compose.yml")
  cleanup() {
    "${compose[@]}" logs --no-color --no-log-prefix engine 2>/dev/null |
      python3 qa/evidence.py events >"$QA_EVIDENCE/engine.jsonl" || true
    qa_provider_compose_teardown "$QA_PROJECT" "$QA_EVIDENCE/teardown.json" "${compose[@]}"
    rm -f "$QA_RUNTIME/chat-first-fixture.json" "$QA_RUNTIME/chat-first-session.json"
  }
  trap cleanup EXIT
  "${compose[@]}" up --detach --wait --wait-timeout 360
  export QA_BASE="http://127.0.0.1:$SUBKIT_HOST_PORT"
fi

args=(test -c "$suite/playwright.config.ts")
if [[ -n ${QA_ONLY:-} ]]; then
  args+=(--grep "$(tr -s ' ' '\n' <<<"$QA_ONLY" | sed 's/[^a-z0-9-]//g' | paste -sd '|' -)")
fi
status=0
"$playwright" "${args[@]}" || status=$?
[[ -f "$QA_EVIDENCE/spec-results.json" ]] || exit "$status"
exit 0
