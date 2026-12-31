#!/usr/bin/env bash
set -euo pipefail
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/release-pin.sh"
umask 077
cd "$(git rev-parse --show-toplevel)"
test "${GITHUB_ACTIONS:-}" != true
source qa/provider-suites/compose-teardown.sh
suite=qa/chat-package23
round=${2:?Round required}
[[ "$round" =~ ^r[23456]$ ]]
export QA_RESULTS="$(realpath "${1:?Reserved evidence directory required}")"
export QA_RESERVATION="${QA_RESERVATION:-$QA_RESULTS/reservation.json}"
test -f "$QA_RESERVATION"
test ! -e "$QA_RESULTS/qa-commit.txt"
if [[ "$round" == r5 ]]; then extra=(qa/exploratory/mcp-member-task/client.mjs); else extra=(); fi
git diff --exit-code HEAD -- "$suite" "${extra[@]}" qa/release.py qa/provider-suites/compose-teardown.sh qa/exploratory/keyboard-cockpit/compose.yml qa/package-lock.json
git rev-parse HEAD > "$QA_RESULTS/qa-commit.txt"
sha256sum "$suite"/{run.sh,common.mjs,"$round.mjs"} qa/release.py qa/provider-suites/compose-teardown.sh qa/exploratory/keyboard-cockpit/compose.yml qa/package-lock.json "${extra[@]}" > "$QA_RESULTS/harness.sha256"
export QA_RUNTIME
QA_RUNTIME=$(mktemp -d)
export GITHUB_OUTPUT="$QA_RUNTIME/release-output"
export QA_RELEASE_CACHE="$PWD/../package23-asset-cache"
export SUBKIT_BOOTSTRAP_KEY SUBKIT_DB_PASSWORD MASTER_KEY SUBKIT_HOST_PORT=0 SUBKIT_DB_PORT=0 BIND_ADDRESS=127.0.0.1
SUBKIT_BOOTSTRAP_KEY=$(openssl rand -hex 32)
SUBKIT_DB_PASSWORD=$(openssl rand -hex 24)
MASTER_KEY=$(openssl rand -hex 32)
project="qa-chat-$(openssl rand -hex 6)"
compose=(docker compose -p "$project" -f "$QA_RUNTIME/evidence/docker-compose.yml" -f qa/exploratory/keyboard-cockpit/compose.yml)
cleanup() {
  if [[ -f "$QA_RUNTIME/evidence/docker-compose.yml" ]]; then
    qa_provider_compose_teardown "$project" "$QA_RESULTS/teardown.json" "${compose[@]}"
  else
    printf '%s\n' '{"compose_started":false}' > "$QA_RESULTS/teardown.json"
  fi
  rm -rf -- "$QA_RUNTIME"
}
trap cleanup EXIT
python3 qa/release.py resolve-tag "$QA_PIN_TAG"
cp "$QA_RUNTIME/evidence/"{SHA256SUMS,SHA256SUMS.sig,release.json} "$QA_RESULTS/"
test "$(jq -r .product_commit "$QA_RESULTS/release.json")" = "$QA_PIN_COMMIT"
export SUBKIT_IMAGE
SUBKIT_IMAGE=$(jq -r .engine_image "$QA_RESULTS/release.json")
if [[ "$round" == r4 ]]; then
  export QA_CLI="$QA_RUNTIME/subkit-linux-x64"
  mkdir -p "$QA_RUNTIME/cli-home"
  gh release download "$QA_PIN_TAG" -R MikeBild/subkit -p subkit-linux-x64 -O "$QA_CLI"
  cli_sha=$(jq -r '.asset_digests["subkit-linux-x64"] | sub("^sha256:"; "")' "$QA_RESULTS/release.json")
  printf '%s  %s\n' "$cli_sha" "$QA_CLI" | sha256sum -c -
  printf '%s\n' "$cli_sha" > "$QA_RESULTS/cli-binary.sha256"
  chmod 700 "$QA_CLI"
  test "$("$QA_CLI" --version)" = "$QA_PIN_VERSION"
fi
SUBKIT_ALLOW_MOCK=1 "${compose[@]}" up -d --wait --wait-timeout 180
test "$(docker inspect --format '{{.Image}}' "$("${compose[@]}" ps -q engine)")" = "$(jq -r .engine_config_digest "$QA_RESULTS/release.json")"
binary=$("${compose[@]}" exec -T engine sha256sum /usr/local/bin/engine.bin | cut -d' ' -f1)
test "sha256:$binary" = "$(jq -r '.asset_digests.engine_linux_x64' "$QA_RESULTS/release.json")"
printf '%s\n' "$binary" > "$QA_RESULTS/engine-binary.sha256"
export QA_BASE="http://$("${compose[@]}" port engine 3000)"
export QA_ENGINE_CONTAINER=$("${compose[@]}" ps -q engine)
node "$suite/$round.mjs"
