#!/usr/bin/env bash
set -euo pipefail
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/release-pin.sh"
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/lib/launcher-stage.sh"
umask 077
cd "$(git rev-parse --show-toplevel)"
export QA_CONNECTORS_DIR="$PWD/qa/exploratory/connectors"
mkdir -p "$PWD/.runtime"
export QA_RUNTIME=${QA_RUNTIME:-$(mktemp -d "$PWD/.runtime/connectors.XXXXXX")}
export QA_RESULTS="${QA_RESULTS:-$QA_RUNTIME/evidence}"
mkdir -p "$QA_RUNTIME/home" "$QA_RESULTS"
printf "Evidence directory: %s\n" "$QA_RESULTS"
qa_launcher_stage "$QA_RESULTS" release
export SUBKIT_IMAGE=${SUBKIT_IMAGE:-$QA_PIN_ENGINE_IMAGE}
export SUBKIT_HOST_PORT=${SUBKIT_HOST_PORT:-0} SUBKIT_DB_PORT=${SUBKIT_DB_PORT:-0}
export SUBKIT_BOOTSTRAP_KEY=$(openssl rand -hex 32)
export SUBKIT_DB_PASSWORD=$(openssl rand -hex 24)
export MASTER_KEY=$(openssl rand -hex 32)
export QA_RELEASE_TAG=${QA_RELEASE_TAG:-$QA_PIN_TAG}
assets=${QA_RELEASE_CACHE:-$QA_RUNTIME}
mkdir -p "$assets"
for asset in docker-compose.yml subkit-linux-x64 SHA256SUMS SHA256SUMS.sig; do
  if [[ ! -f "$assets/$asset" ]]; then
    curl -fsSL --retry 2 "https://github.com/MikeBild/subkit/releases/download/${QA_RELEASE_TAG:-$QA_PIN_TAG}/$asset" -o "$assets/$asset"
  fi
done
openssl pkeyutl -verify -pubin -inkey "${QA_RELEASE_PUBLIC_KEY:-qa/release-public-key.pem}" -rawin -in "$assets/SHA256SUMS" -sigfile "$assets/SHA256SUMS.sig"
(cd "$assets" && grep -E '  (docker-compose.yml|subkit-linux-x64)$' SHA256SUMS | sha256sum -c -)
install -m 700 "$assets/subkit-linux-x64" "$QA_RUNTIME/subkit"
subject_version=$(python3 qa/lib/subject_version.py)
[[ $("$QA_RUNTIME/subkit" --version) == "$subject_version" ]]
project="${QA_PROJECT:-subkit-connectors-$(openssl rand -hex 5)}"
compose=(docker compose -p "$project" -f "$assets/docker-compose.yml" -f "$QA_CONNECTORS_DIR/compose.yml")
started=$(date +%s)
cleanup() {
  rc=$?
  set +e
  "${compose[@]}" logs --no-color --no-log-prefix engine 2>/dev/null | python3 qa/evidence.py events > "$QA_RESULTS/engine.jsonl"
  if [[ -f "$QA_RUNTIME/cli-debug.raw" ]]; then
    python3 qa/evidence.py cli-debug < "$QA_RUNTIME/cli-debug.raw" > "$QA_RESULTS/cli-runtime.jsonl"
    rm -f "$QA_RUNTIME/cli-debug.raw"
  fi
  for service in engine postgres object-store receiver-a receiver-b; do
    "${compose[@]}" exec -T "$service" cat /proc/1/status /proc/1/stat 2>/dev/null \
      | python3 "$QA_CONNECTORS_DIR/resources.py" "$service"
  done > "$QA_RESULTS/container-resources.jsonl"
  source qa/provider-suites/compose-teardown.sh
  qa_provider_compose_teardown "$project" "$QA_RESULTS/teardown.json" "${compose[@]}"
  [[ "$QA_PROVIDER_CLEANUP_VERIFIED" == true && "$QA_PROVIDER_REMAINING_RESOURCES" == 0 ]] || rc=1
  remaining=$(docker ps -aq --filter "label=com.docker.compose.project=$project" | wc -l)
  volumes=$(docker volume ls -q --filter "label=com.docker.compose.project=$project" | wc -l)
  networks=$(docker network ls -q --filter "label=com.docker.compose.project=$project" | wc -l)
  printf '{"wall_seconds":%d,"containers_remaining":%d,"volumes_remaining":%d,"networks_remaining":%d,"case_exit":%d}\n' "$(( $(date +%s) - started ))" "$remaining" "$volumes" "$networks" "$rc" > "$QA_RESULTS/run.json"
  rm -rf "$QA_RUNTIME/home"
  rm -f "$QA_RUNTIME/subkit" "$QA_RUNTIME/definition.json"
  if (( remaining || volumes || networks )); then exit 1; fi
  exit "$rc"
}
trap cleanup EXIT
qa_launcher_stage "$QA_RESULTS" compose-dependencies
"${compose[@]}" up -d --wait --wait-timeout 240
export QA_BASE="http://$("${compose[@]}" port engine 3000)"
export QA_RECEIVER_A="http://$("${compose[@]}" port receiver-a 8081)/count"
export QA_RECEIVER_B="http://$("${compose[@]}" port receiver-b 8081)/count"
export QA_ENGINE_ID=$(docker inspect --format '{{.Image}}' "$("${compose[@]}" ps -q engine)")
export QA_ENGINE_BINARY_SHA=$("${compose[@]}" exec -T engine sha256sum /usr/local/bin/engine.bin | cut -d' ' -f1)
[[ "$QA_ENGINE_BINARY_SHA" == "$(awk '$2 == "engine_linux_x64" {print $1}' "$assets/SHA256SUMS")" ]]
export QA_CLI_SHA=$(sha256sum "$QA_RUNTIME/subkit" | cut -d' ' -f1)
export QA_MACHINE_SHA=$(sha256sum /etc/machine-id | cut -d' ' -f1)
export QA_CHROMIUM_EXECUTABLE=${QA_CHROMIUM_EXECUTABLE:-$(command -v chromium)}
if [[ -n "${QA_RELEASE:-}" ]]; then printf "%s\n" "$QA_RELEASE" > "$QA_RESULTS/release.json"; fi
qa_launcher_stage "$QA_RESULTS" journey
node "$QA_CONNECTORS_DIR/cases.mjs"
