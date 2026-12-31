#!/usr/bin/env bash
set -euo pipefail
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/release-pin.sh"
umask 077
source_dir=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$source_dir/../../.." && pwd)
output=$(realpath -m "${1:?Supply an empty output directory}")
release=${2:-$QA_PIN_TAG}
case "${3:-chat}" in
  chat) journey=journey.mjs ;;
  push-digest) journey=push-digest.mjs ;;
  pause-limit) journey=pause-limit.mjs ;;
  chat-typed-approval|chat-draft-save-contract) journey=chat-typed-approval.mjs ;;
  channel-pause|channel-rate|channel-removal|channel-severity|channel-circuit|rule-test) journey=notification-channel-pause.mjs ;;
  *) echo "Unknown Slack fixture journey" >&2; exit 2 ;;
esac
test "$(uname -s)" = Linux
test "${GITHUB_ACTIONS:-}" != true
mkdir -p "$output"
test -z "$(ls -A "$output")"
runtime=$(mktemp -d)
project="subkit-slack-chat-${runtime##*.}"
project=${project,,}
export QA_CHAT_SOURCE="$source_dir" QA_CHAT_FIXTURE="$runtime"
export QA_CHAT_ASSETS="$runtime/assets"
export QA_CHAT_PYTHON_IMAGE=python@sha256:e48f59cdba69a3cbd9ed2cf0f348d90d45a8d350d98134cf1070bc106ee9ed90
mkdir -p "$runtime"/{config,assets}
compose=(docker compose -p "$project" -f "$QA_CHAT_ASSETS/docker-compose.yml" -f "$source_dir/compose.yml")
started=false
cleanup() {
  status=$?
  set +e
  if "$started"; then
    "${compose[@]}" logs --no-color --no-log-prefix engine 2>/dev/null |
      python3 "$root/qa/evidence.py" events > "$output/engine.jsonl"
    "${compose[@]}" logs --no-color --no-log-prefix engine postgres 2>/dev/null |
      python3 "$source_dir/diagnostics.py" > "$output/install-runtime.jsonl"
    source "$root/qa/provider-suites/compose-teardown.sh"
    qa_provider_compose_teardown "$project" "$output/teardown.json" "${compose[@]}"
    [[ "$QA_PROVIDER_CLEANUP_VERIFIED" == true && "$QA_PROVIDER_REMAINING_RESOURCES" == 0 ]] || status=1
  fi
  date -u +%FT%TZ > "$output/end.txt"
  printf '%s\n' "$status" > "$output/exit-code.txt"
  rm -rf "$runtime"
  exit "$status"
}
trap cleanup EXIT
date -u +%FT%TZ > "$output/start.txt"
git -C "$root" rev-parse HEAD > "$output/qa-commit.txt"
if [[ "$journey" == push-digest.mjs ]]; then
  export QA_CHAT_PUBLIC_BASE_URL=https://qa-push.example.test
fi
if [[ "$journey" == push-digest.mjs || "$journey" == pause-limit.mjs || "$journey" == chat-typed-approval.mjs ]]; then
  harness=(qa/exploratory/slack-chat/{run.sh,compose.yml,fixture.py} "qa/exploratory/slack-chat/$journey")
  git -C "$root" diff --quiet HEAD -- "${harness[@]}"
  git -C "$root" merge-base --is-ancestor HEAD origin/main
  (cd "$root"; sha256sum "${harness[@]}") > "$output/harness-sha256.txt"
fi
if [[ -n ${QA_CHAT_RELEASE_CACHE:-} ]]; then
  for file in SHA256SUMS SHA256SUMS.sig engine_linux_x64 docker-compose.yml; do
    ln "$QA_CHAT_RELEASE_CACHE/$file" "$QA_CHAT_ASSETS/$file" || cp "$QA_CHAT_RELEASE_CACHE/$file" "$QA_CHAT_ASSETS/$file"
  done
fi
GITHUB_OUTPUT="$runtime/release-output" QA_RUNTIME="$runtime/resolved" python3 "$root/qa/release.py" resolve-tag "$release"
sed -n 's/^release=//p' "$runtime/release-output" | jq -e --arg tag "$release" 'select(.tag==$tag)' > "$output/release.json"
for file in SHA256SUMS SHA256SUMS.sig engine_linux_x64 docker-compose.yml; do
  if [[ ! -f "$QA_CHAT_ASSETS/$file" ]]; then
    curl -fsSL --retry 2 "https://github.com/MikeBild/subkit/releases/download/$release/$file" -o "$QA_CHAT_ASSETS/$file"
  fi
done
openssl pkeyutl -verify -pubin -inkey "${QA_RELEASE_PUBLIC_KEY:-$root/qa/release-public-key.pem}" -rawin -in "$QA_CHAT_ASSETS/SHA256SUMS" -sigfile "$QA_CHAT_ASSETS/SHA256SUMS.sig"
(cd "$QA_CHAT_ASSETS" && grep -E '  (docker-compose.yml|engine_linux_x64)$' SHA256SUMS | sha256sum -c -)
chmod u+x "$QA_CHAT_ASSETS/engine_linux_x64"
cp "$QA_CHAT_ASSETS/"{SHA256SUMS,SHA256SUMS.sig} "$output/"
if [[ "${3:-chat}" == channel-removal ]]; then
  export QA_CHANNEL_CLI="$runtime/subkit-linux-x64"
  curl -fsSL --retry 2 "https://github.com/MikeBild/subkit/releases/download/$release/subkit-linux-x64" -o "$QA_CHANNEL_CLI"
  cli_sha=$(awk '$2=="subkit-linux-x64" {print $1}' "$QA_CHAT_ASSETS/SHA256SUMS")
  printf '%s  %s\n' "$cli_sha" "$QA_CHANNEL_CLI" | sha256sum -c -
  chmod 700 "$QA_CHANNEL_CLI"
  printf '%s\n' "$cli_sha" > "$output/cli-sha256.txt"
fi
export SUBKIT_DB_PASSWORD="$(openssl rand -hex 24)" MASTER_KEY="$(openssl rand -hex 32)"
export SUBKIT_BOOTSTRAP_KEY="$(openssl rand -hex 32)"
export QA_SLACK_SECRET="$(openssl rand -hex 32)" QA_SLACK_BOT="xoxb-qa-$(openssl rand -hex 24)" QA_MODEL_KEY="$(openssl rand -hex 24)"
openssl req -x509 -nodes -quiet -newkey rsa:2048 -days 1 -subj /CN=SubKit-QA-fixture-CA -keyout "$runtime/ca.key" -out "$runtime/ca.crt"
openssl req -nodes -quiet -newkey rsa:2048 -subj /CN=slack.com -keyout "$runtime/slack.key" -out "$runtime/slack.csr"
printf 'subjectAltName=DNS:slack.com,DNS:fcm.googleapis.com\nextendedKeyUsage=serverAuth\n' > "$runtime/slack.ext"
openssl x509 -req -in "$runtime/slack.csr" -CA "$runtime/ca.crt" -CAkey "$runtime/ca.key" -CAcreateserial -days 1 -extfile "$runtime/slack.ext" -out "$runtime/slack.crt"
read -r QA_CHAT_ENGINE_PORT QA_CHAT_STATE_PORT < <(python3 - <<'PY'
import socket
with socket.socket() as a, socket.socket() as b:
    for item in (a,b):
        item.bind(("127.0.0.1",0))
    print(a.getsockname()[1],b.getsockname()[1])
PY
)
export QA_CHAT_ENGINE_PORT QA_CHAT_STATE_PORT
export QA_BASE="http://127.0.0.1:$QA_CHAT_ENGINE_PORT" QA_STATE="http://127.0.0.1:$QA_CHAT_STATE_PORT"
started=true
"${compose[@]}" up -d --wait --wait-timeout 120 postgres object-store fixture
SUBKIT_ALLOW_MOCK=1 "${compose[@]}" up -d engine
engine=$("${compose[@]}" ps -q engine)
fixture=$("${compose[@]}" ps -q fixture)
internal=$(docker network inspect "$project"_default --format '{{.Internal}}')
test "$internal" = true
test "$(docker inspect "$engine" --format '{{len .NetworkSettings.Networks}}')" = 1
fixture_ip=$(docker inspect "$fixture" --format '{{(index .NetworkSettings.Networks "'"$project"'_default").IPAddress}}')
test "$(docker exec "$engine" getent ahostsv4 slack.com | awk 'NR==1{print $1}')" = "$fixture_ip"
if [[ "$journey" == push-digest.mjs ]]; then
  test "$(docker exec "$engine" getent ahostsv4 fcm.googleapis.com | awk 'NR==1{print $1}')" = "$fixture_ip"
  printf '{"hostname":"fcm.googleapis.com","resolves_to_isolated_fixture":true}\n' > "$output/push-fixture-isolation.json"
fi
jq -n '{engine_network_internal:true,engine_network_count:1,slack_hostname_resolves_to_owned_tls_sink:true}' > "$output/isolation.json"
for ((i=0;i<75;i++)); do
  if curl --noproxy '*' -fsS "$QA_BASE/ready" >/dev/null 2>&1; then break; fi
  sleep 1
done
curl --noproxy '*' -fsS "$QA_BASE/ready" >/dev/null
export QA_CHAT_ENGINE_CONTAINER="$engine"
node "$source_dir/$journey" "$output" "${3:-chat}"
