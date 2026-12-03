#!/usr/bin/env bash
# Deterministic regression: no binary, network, Desktop bundle or GUI required.
set -euo pipefail
source qa/desktop/object-store-failover.sh
root="$(mktemp -d)"
trap 'rm -rf "$root"' EXIT
events="$root/events"

record_object_store_selection() { printf '%s|%s|%s\n' "$1" "$2" "$3" >> "$events"; }
cleanup_primary() { printf '%s\n' cleanup_primary >> "$events"; }
start_primary() { return "$PRIMARY_EXIT"; }
start_fallback() { printf '%s\n' start_fallback >> "$events"; return "$FALLBACK_EXIT"; }

: > "$events"
PRIMARY_EXIT=0 FALLBACK_EXIT=0 QA_DESKTOP_ALLOW_RUSTFS_FALLBACK=true
run_object_store_failover
[[ "$QA_DESKTOP_OBJECT_STORE_RESOLVED" == seaweedfs ]]
[[ "$(cat "$events")" == 'seaweedfs|preferred_ready|passed' ]]

: > "$events"
PRIMARY_EXIT=1 FALLBACK_EXIT=0 QA_DESKTOP_ALLOW_RUSTFS_FALLBACK=true
if ! run_object_store_failover; then
  echo "Expected successful RustFS fallback." >&2
  exit 1
fi
[[ "$QA_DESKTOP_OBJECT_STORE_RESOLVED" == rustfs_fallback ]]
expected=$'seaweedfs|seaweedfs_child_readiness_or_signed_roundtrip_failed|failed\ncleanup_primary\nrustfs_fallback|primary_failed_attempting_rustfs|attempted\nstart_fallback\nrustfs_fallback|seaweedfs_child_readiness_or_signed_roundtrip_failed|passed'
[[ "$(cat "$events")" == "$expected" ]]

: > "$events"
PRIMARY_EXIT=1 FALLBACK_EXIT=9 QA_DESKTOP_ALLOW_RUSTFS_FALLBACK=true
if run_object_store_failover; then
  echo "Expected RustFS fallback failure." >&2
  exit 1
else
  status=$?
fi
[[ "$status" == 9 && -z "${QA_DESKTOP_OBJECT_STORE_RESOLVED:-}" ]]
tail -n 1 "$events" | grep -Fxq 'rustfs_fallback|rustfs_start_or_signed_roundtrip_failed|failed'
PRIMARY_EXIT=7 QA_DESKTOP_ALLOW_RUSTFS_FALLBACK=false
if run_object_store_failover; then
  echo "Expected the original failure with fallback disabled." >&2
  exit 1
else
  status=$?
fi
[[ "$status" == 7 && -z "${QA_DESKTOP_OBJECT_STORE_RESOLVED:-}" ]]
printf '%s\n' '{"status":"passed","case":"seaweed_child_failure_attempts_then_records_rustfs_fallback"}'
