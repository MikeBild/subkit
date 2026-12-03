#!/usr/bin/env bash
# Usage: bash qa/exploratory/profile-activation.sh /path/to/verified/subkit-linux-x64
set -euo pipefail
: "${1:?verified SubKit release CLI required}"
container=$(docker run -d --network none --tmpfs /root:mode=0700 --entrypoint sleep \
  postgres:18.6-trixie@sha256:4ef4dbc939d61acea57712655ddb4b4ab27419c913f94cca0cd57cb3ea3c2280 120)
trap 'docker rm -f "$container" >/dev/null' EXIT
docker cp "$1" "$container:/tmp/subkit"
cli() { docker exec -e NO_COLOR=1 "$container" /tmp/subkit "$@"; }
capture() {
  local output
  output=$(cli "$@")
  printf '%s\n' "$output" >&2
  printf '%s\n' "$output"
}
capture --version >/dev/null
capture profile add --name synthetic-a --engine-url http://127.0.0.1:38101 --api-key synthetic-placeholder >/dev/null
capture profile use synthetic-a >/dev/null
before=$(capture profile show)
added=$(capture profile add --name synthetic-b --engine-url http://127.0.0.1:38102 --api-key synthetic-placeholder)
listed=$(capture profile list)
after=$(capture profile show)
capture profile use synthetic-a >/dev/null
restored=$(capture profile show)
grep -q '^synthetic-a (active)' <<<"$before"
grep -q '^synthetic-a (active)' <<<"$restored"
if grep -qi 'profile use synthetic-b.*to activate' <<<"$added" && grep -q '^synthetic-b (active)' <<<"$after"; then
  grep -Eq '^[[:space:]]*\*[[:space:]]+synthetic-b[[:space:]]' <<<"$listed"
  echo 'FAIL: add said activation was pending, but B was active immediately.' >&2
  exit 1
fi
