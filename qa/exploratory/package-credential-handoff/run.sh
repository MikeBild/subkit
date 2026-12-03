#!/usr/bin/env bash
source "$(dirname "${BASH_SOURCE[0]}")/../../lib/compose-object-store-secret.sh"
set -euo pipefail
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/release-pin.sh"
umask 077
case "${2:-workflow}" in
  workflow) journey=journey.mjs ;;
  knowledge) journey=knowledge.mjs ;;
  linked) journey=linked.mjs ;;
  filtered-files) journey=../../files-results/package.mjs ;;
  cockpit-lifecycle) journey=../cockpit-package-lifecycle/journey.mjs ;;
  curated-document) journey=curated-document.mjs ;;
  chat-document) journey=chat-document.mjs ;;
  anonymous-feedback) journey=../cockpit-feedback/anonymous.mjs ;;
  *) printf 'Unknown package journey: %s\n' "$2" >&2; exit 2 ;;
esac
shared_substrate=false
if [[ "$journey" == ../../files-results/package.mjs || "$journey" == ../cockpit-package-lifecycle/journey.mjs || "$journey" == curated-document.mjs || "$journey" == chat-document.mjs ]]; then
  shared_substrate=true
fi
root=$(cd "$(dirname "$0")/../../.." && pwd)
test "$(uname -s)" = Linux && test "${GITHUB_ACTIONS:-}" != true
output=$(realpath -m "${1:?Supply an empty output directory}")
mkdir -p "$output"
test -z "$(ls -A "$output")"
runtime=$(mktemp -d)
managed_release=${QA_RELEASE:-}
project="subkit-portability-${runtime##*.}"
project=${project,,}
mkdir -p "$runtime"/{evidence,docker}
printf '{}\n' >"$runtime/docker/config.json"
export DOCKER_CONFIG="$runtime/docker" QA_RUNTIME="$runtime"
export SUBKIT_DB_PASSWORD=unused SUBKIT_DB_PORT=65535
compose=(docker compose -f "$runtime/evidence/docker-compose.yml")
declare -a children=()
cleanup() {
  local status=$? role remain
  local down=0 count=0 verified=true
  source "$root/qa/provider-suites/compose-teardown.sh"
  for pid in "${children[@]}"; do kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; done
  if [ -e "$runtime/evidence/docker-compose.yml" ]; then
    for role in source target; do
      if [ ! -f "$runtime/$role/ports.yml" ]; then continue; fi
      qa_provider_compose_teardown "$project-$role" "$output/teardown-$role.json"         "${compose[@]}" -p "$project-$role" -f "$runtime/$role/ports.yml"
      remain=$QA_PROVIDER_REMAINING_RESOURCES
      printf '{"workspace":"%s","remaining_resources":%s}\n' "$role" "$remain" >>"$output/cleanup.jsonl"
      if [[ "$QA_PROVIDER_CLEANUP_VERIFIED" != true ]]; then verified=false; fi
      if ((QA_PROVIDER_TEARDOWN_EXIT)); then down=1; fi
      if [[ "$remain" != null ]]; then count=$((count + remain)); fi
    done
  fi
  for role in source target; do
    if [[ $shared_substrate == true && "$role" == target ]]; then continue; fi
    [[ -s "$output/teardown-$role.json" ]] || verified=false
  done
  jq -n --argjson down "$down" --argjson verified "$verified" --argjson count "$count"     '{compose_down_exit:$down,cleanup_verified:$verified,remaining_project_resources:$count}' >"$output/teardown.json"
  if [[ "$verified" != true ]] || ((down || count)); then status=1; fi
  rm -rf -- "$runtime"
  date -u +%FT%TZ > "$output/end.txt"
  printf '%s\n' "$status" > "$output/exit-code.txt"
  exit "$status"
}
trap cleanup EXIT
date -u +%FT%TZ > "$output/start.txt"
git -C "$root" rev-parse HEAD > "$output/qa-commit.txt"
hostname | sha256sum | cut -d' ' -f1 > "$output/host-sha256.txt"
cd "$root"
if [[ "$journey" == ../../files-results/package.mjs ]]; then
  git diff --quiet HEAD -- qa/files-results/package.mjs qa/exploratory/package-credential-handoff/run.sh qa/release.py qa/evidence.py qa/provider-suites/compose-teardown.sh
  sha256sum qa/files-results/package.mjs qa/exploratory/package-credential-handoff/run.sh qa/release.py qa/release-public-key.pem qa/evidence.py qa/provider-suites/compose-teardown.sh >"$output/harness-sha256.txt"
fi
export GITHUB_OUTPUT="$runtime/release-output"
if [[ -n "$managed_release" ]]; then
  python3 qa/release.py resolve
else
  python3 qa/release.py resolve-tag "${QA_RELEASE_TAG:-$QA_PIN_TAG}"
fi
export QA_RELEASE
QA_RELEASE=$(sed -n 's/^release=//p' "$GITHUB_OUTPUT")
export QA_RELEASE_TAG=$(jq -er .tag <<< "$QA_RELEASE")
printf '%s\n' "$QA_RELEASE" > "$output/release.json"
python3 qa/release.py download docker-compose.yml
mv "$runtime/docker-compose.yml" "$runtime/evidence/docker-compose.yml"
export QA_CLI="$runtime/subkit-linux-x64"
if [ -n "${QA_PORTABILITY_CLI_BINARY:-}" ]; then cp -- "$QA_PORTABILITY_CLI_BINARY" "$QA_CLI"
else python3 qa/release.py download subkit-linux-x64; fi
binary="$runtime/engine_linux_x64"
if [ -n "${QA_PORTABILITY_ENGINE_BINARY:-}" ]; then cp -- "$QA_PORTABILITY_ENGINE_BINARY" "$binary"
else curl -fsSL --retry 3 "https://github.com/MikeBild/subkit/releases/download/$QA_RELEASE_TAG/engine_linux_x64" -o "$binary"; fi
for file in "$binary" "$QA_CLI"; do
  digest=$(jq -r --arg name "${file##*/}" '.asset_digests[$name] | sub("^sha256:";"")' "$output/release.json")
  printf '%s  %s\n' "$digest" "$file" | sha256sum -c -
  chmod 700 "$file"
done
"$QA_CLI" --version > "$output/cli-version.txt"
cp "$runtime/evidence"/SHA256SUMS{,.sig} "$output/"
read -r a db_a s3_a b db_b s3_b < <(python3 - <<'PY'
import socket
sockets=[socket.socket() for _ in range(6)]
for conn in sockets: conn.bind(("127.0.0.1",0))
print(*(conn.getsockname()[1] for conn in sockets))
PY
)
start() {
  local role=$1 port=$2 database=$3 s3=$4 dir="$runtime/$1"
  local pass key master s3_secret database_name=subkit bucket=subkit
  mkdir -p "$dir"/{home,config,state}
  pass=$(openssl rand -hex 20)
  key=$(openssl rand -hex 32)
  master=$(openssl rand -hex 32)
  printf '%s' "$key" >"$dir/bootstrap"
  printf 'http://127.0.0.1:%s\n' "$port" >"$dir/origin"
  if [[ $shared_substrate == true && "$role" == target ]]; then
    database="$db_a"
    s3="$s3_a"
    pass="$shared_pass"
    s3_secret="$shared_s3_secret"
    database_name=subkit_target
    bucket=subkit-target
  else
  cat >"$dir/ports.yml" <<YAML
services:
  object-store:
    ports: ["127.0.0.1:$s3:9000"]
YAML
  local service=("${compose[@]}" -p "$project-$role" -f "$dir/ports.yml")
  SUBKIT_DB_PORT="$database" SUBKIT_DB_PASSWORD="$pass" "${service[@]}" up -d --wait --wait-timeout 180 postgres object-store
  if [[ $shared_substrate == true ]]; then
    shared_pass="$pass"
    "${service[@]}" exec -T postgres createdb -U subkit subkit_target
    for name in subkit subkit-target; do
      "${service[@]}" exec -T object-store sh -ec '
        echo "s3.bucket.create -name $1" | timeout 20 weed shell -master 127.0.0.1:9333 -filer 127.0.0.1:8888 >/dev/null
        wget -q -O /dev/null "http://127.0.0.1:8888/buckets/$1/"
      ' sh "$name"
    done
  else
    "${service[@]}" run --rm --no-deps object-store-init
  fi
  s3_secret=$(qa_compose_object_store_secret "${service[@]}")
  if [[ $shared_substrate == true ]]; then shared_s3_secret="$s3_secret"; fi
  fi
  env -i TZ=UTC PATH="$PATH" HOME="$dir/home" CONFIGURATION_DIRECTORY="$dir/config" STATE_DIRECTORY="$dir/state" \
    NODE_ENV=production ENGINE_LISTEN_HOST=127.0.0.1 PORT="$port" \
    DATABASE_URL="postgres://subkit:$pass@127.0.0.1:$database/$database_name" \
    MASTER_KEY="$master" SUBKIT_BOOTSTRAP_KEY="$key" LLM_PROVIDER=mock \
    OBJECT_STORAGE_ENDPOINT="http://127.0.0.1:$s3" OBJECT_STORAGE_REGION=us-east-1 OBJECT_STORAGE_BUCKET="$bucket" \
    OBJECT_STORAGE_ACCESS_KEY_ID=subkit OBJECT_STORAGE_SECRET_ACCESS_KEY="$s3_secret" OBJECT_STORAGE_PATH_STYLE=true \
    "$binary" >"$dir/engine.private.log" 2>&1 &
  children+=("$!")
}
start source "$a" "$db_a" "$s3_a"
start target "$b" "$db_b" "$s3_b"
for port in "$a" "$b"; do
  for _ in $(seq 1 60); do
    if curl --noproxy '*' -fsS "http://127.0.0.1:$port/ready" >/dev/null 2>&1; then break; fi
    sleep 1
  done
  curl --noproxy '*' -fsS "http://127.0.0.1:$port/ready" >/dev/null
done
export QA_PORTABILITY_OUTPUT="$output"
export QA_CHROMIUM=${QA_CHROMIUM_EXECUTABLE:-${QA_CHROMIUM:-/usr/bin/chromium}}
if [[ $shared_substrate == true ]]; then
  export QA_SOURCE_BASE="http://127.0.0.1:$a" QA_TARGET_BASE="http://127.0.0.1:$b"
  export QA_SOURCE_BOOTSTRAP="$(cat "$runtime/source/bootstrap")"
  export QA_TARGET_BOOTSTRAP="$(cat "$runtime/target/bootstrap")"
  export QA_COCKPIT_PACKAGE_OUTPUT="$output"
  jq -n --arg sha "$(sha256sum "$binary" | cut -d' ' -f1)"     '{engine_substrate:"two signed native Linux Engine processes",engine_sha256:$sha,databases:2,object_store_buckets:2,dependency_projects:1}' >"$output/substrate.json"
fi
result=0
node "$root/qa/exploratory/package-credential-handoff/$journey" || result=$?
if [[ -f "$runtime/source/engine.private.log" && -f "$runtime/target/engine.private.log" ]]; then
  for role in source target; do
    python3 "$root/qa/cloud/audit-engine-evidence.py" <"$runtime/$role/engine.private.log" >"$output/$role-http.jsonl"
    python3 "$root/qa/evidence.py" events <"$runtime/$role/engine.private.log" >"$output/$role-engine.jsonl"
  done
fi
if [[ "$journey" == knowledge.mjs && -n "$managed_release" && -s "$output/runtime.jsonl" ]]; then
  python3 "$root/qa/cloud/operational_receipt.py" knowledge-package "$output/runtime.jsonl" "$QA_RELEASE_TAG" >"$output/spec-results.json"
  if ! jq -se 'map(select(.event == "error")) | length == 0' "$output/runtime.jsonl" >/dev/null; then
    exit "$result"
  fi
  # The managed runner adjudicates observed outcomes from the fixed case receipt.
  exit 0
fi
exit "$result"
