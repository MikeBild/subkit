#!/usr/bin/env bash
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/../../.." && pwd)
cd "$root"
output=$(realpath -m "${1:?Supply an empty evidence directory}")
test ! -d "$output" || test -z "$(ls -A "$output")"
scratch=$(mktemp -d)
cleanup(){
  local status=$?
  if [[ -n "${RUSTFS_PID:-}" ]]; then
    kill "$RUSTFS_PID" 2>/dev/null || true
    wait "$RUSTFS_PID" 2>/dev/null || true
  fi
  local stopped=true
  if [[ -n "${QA_OIDC_S3_PORT:-}" ]] && ss -Hlt "sport = :$QA_OIDC_S3_PORT" | read -r _; then
    stopped=false
    status=1
  fi
  rm -rf "$scratch"
  if [[ -d "$output" ]]; then
    if [[ "$stopped" == false && -s "$output/teardown.json" ]]; then
      jq '.cleanup_verified=false' "$output/teardown.json" > "$output/teardown.partial"
      mv "$output/teardown.partial" "$output/teardown.json"
    fi
    jq -n --argjson stopped "$stopped" --argjson exit "$status" '{listener_stopped:$stopped,scratch_removed:true,exit_code:$exit}' > "$output/rustfs-cleanup.json"
  fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
source qa/desktop/oidc-object-store/probe.sh
source qa/desktop/oidc-object-store/rustfs.sh
export QA_OIDC_S3_PORT=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])')
export QA_OIDC_S3_ACCESS="qa$(openssl rand -hex 10)" QA_OIDC_S3_SECRET="$(openssl rand -hex 24)"
prepare_rustfs "$scratch/archive"
start_rustfs "$scratch"
ss -Hltpn "sport = :$QA_OIDC_S3_PORT" | awk -v port="$QA_OIDC_S3_PORT" '$4=="127.0.0.1:"port {found=1} END {exit !found}'
export QA_S3_PROVENANCE="$scratch/archive/provenance.json"
export QA_S3_SCRATCH="$scratch"
bash qa/exploratory/installed-cockpit-positive/run.sh "$output" "$root/qa/exploratory/recipes-s3/journey.mjs"
