#!/usr/bin/env bash
set -euo pipefail
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/release-pin.sh"
umask 077
cd "$(git rev-parse --show-toplevel)"
source qa/provider-suites/compose-teardown.sh
export QA_CLOUDFLARE_DIR="$PWD/qa/exploratory/package18-recipes"
export QA_RUNTIME
QA_RUNTIME=$(mktemp -d "$PWD/../cloudflare-runtime.XXXXXX")
export QA_RESULTS=${1:?Supply a reserved evidence directory}
reservation=${2:-$QA_RESULTS/reservation.json}
[[ -f "$reservation" && ! -e "$QA_RESULTS/result.json" ]]
mkdir -p "$QA_RESULTS"
export GITHUB_OUTPUT="$QA_RUNTIME/release-output"
export QA_RELEASE_CACHE="$PWD/../package18-asset-cache"
git diff --exit-code HEAD -- "$QA_CLOUDFLARE_DIR" qa/release.py
git rev-parse HEAD > "$QA_RESULTS/qa-commit.txt"
sha256sum qa/exploratory/package18-recipes/{run.sh,compose.yml,fixture.mjs,journey.mjs,verify-log.py,round-three.mjs,round-four.mjs} qa/release.py qa/provider-suites/compose-teardown.sh > "$QA_RESULTS/harness.sha256"
export QA_ZONE_TOKEN
QA_ZONE_TOKEN=$(openssl rand -hex 32)
export SUBKIT_BOOTSTRAP_KEY SUBKIT_DB_PASSWORD MASTER_KEY
SUBKIT_BOOTSTRAP_KEY=$(openssl rand -hex 32)
SUBKIT_DB_PASSWORD=$(openssl rand -hex 24)
MASTER_KEY=$(openssl rand -hex 32)
export SUBKIT_HOST_PORT=0 SUBKIT_DB_PORT=0 BIND_ADDRESS=127.0.0.1
project="qa-pkg18-$(openssl rand -hex 6)"
compose=(docker compose -p "$project" -f "$QA_RUNTIME/evidence/docker-compose.yml" -f "$QA_CLOUDFLARE_DIR/compose.yml")
cleanup() {
  if [[ -f "$QA_RUNTIME/evidence/docker-compose.yml" ]]; then
    qa_provider_compose_teardown "$project" "$QA_RESULTS/teardown.json" "${compose[@]}"
    [[ $QA_PROVIDER_CLEANUP_VERIFIED == true && $QA_PROVIDER_REMAINING_RESOURCES == 0 ]]
  else
    printf '%s\n' '{"compose_started":false}' > "$QA_RESULTS/teardown.json"
  fi
}
trap cleanup EXIT
python3 qa/release.py resolve-tag "$QA_PIN_TAG"
cp "$QA_RUNTIME/evidence/release.json" "$QA_RESULTS/release.json"
[[ $(jq -r .product_commit "$QA_RESULTS/release.json") == "$QA_PIN_COMMIT" ]]
export SUBKIT_IMAGE
SUBKIT_IMAGE=$(jq -r .engine_image "$QA_RESULTS/release.json")
SUBKIT_ALLOW_MOCK=1 "${compose[@]}" up -d --wait --wait-timeout 180
[[ $(docker inspect --format '{{.Image}}' "$("${compose[@]}" ps -q engine)") == "$(jq -r .engine_config_digest "$QA_RESULTS/release.json")" ]]
binary=$("${compose[@]}" exec -T engine sha256sum /usr/local/bin/engine.bin | cut -d' ' -f1)
[[ sha256:$binary == "$(jq -r '.asset_digests.engine_linux_x64' "$QA_RESULTS/release.json")" ]]
printf '%s\n' "$binary" > "$QA_RESULTS/engine-binary.sha256"
export QA_BASE="http://$("${compose[@]}" port engine 3000)"
export QA_RECEIVER="http://$("${compose[@]}" port fixture 8081)"
node "$QA_CLOUDFLARE_DIR/journey.mjs"
"${compose[@]}" logs --no-color --no-log-prefix engine > "$QA_RUNTIME/engine.raw"
python3 "$QA_CLOUDFLARE_DIR/verify-log.py" "$QA_RUNTIME/engine.raw" "$QA_RESULTS"
rm -- "$QA_RUNTIME/engine.raw"
