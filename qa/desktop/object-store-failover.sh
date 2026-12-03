#!/usr/bin/env bash
# Shell-level decision gate shared by the bundled Desktop OIDC fixture and its
# deterministic fault-injection test. The caller supplies three functions:
# start_primary, cleanup_primary and start_fallback, plus
# record_object_store_selection <selected> <reason> <status>.
run_object_store_failover() {
  local primary_exit fallback_exit
  unset QA_DESKTOP_OBJECT_STORE_RESOLVED
  if start_primary; then
    QA_DESKTOP_OBJECT_STORE_RESOLVED=seaweedfs
    export QA_DESKTOP_OBJECT_STORE_RESOLVED
    record_object_store_selection seaweedfs preferred_ready passed
    return 0
  else
    primary_exit=$?
  fi
  record_object_store_selection seaweedfs seaweedfs_child_readiness_or_signed_roundtrip_failed failed
  cleanup_primary || true
  if [[ "${QA_DESKTOP_ALLOW_RUSTFS_FALLBACK:-false}" != true ]]; then
    return "${primary_exit}"
  fi
  record_object_store_selection rustfs_fallback primary_failed_attempting_rustfs attempted
  if start_fallback; then
    QA_DESKTOP_OBJECT_STORE_RESOLVED=rustfs_fallback
    export QA_DESKTOP_OBJECT_STORE_RESOLVED
    record_object_store_selection rustfs_fallback seaweedfs_child_readiness_or_signed_roundtrip_failed passed
    return 0
  else
    fallback_exit=$?
  fi
  record_object_store_selection rustfs_fallback rustfs_start_or_signed_roundtrip_failed failed
  return "${fallback_exit}"
}
