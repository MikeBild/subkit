#!/usr/bin/env bash
# Database for one journey run of a launcher (source it, never execute it).
#
#   qa_database_up "$project" "$QA_RESULTS" "${compose[@]}"     sets QA_DATABASE_URL and QA_DATABASE_MODE
#   qa_database_down "$project" "$QA_RESULTS/teardown.json" "${compose[@]}"
#
# Default (hosted runners): the release's Compose Postgres, as before, torn down with evidence.
# QA_EXTERNAL_DATABASE_URL set (sofakit factory jobs, which have no Docker): that database,
# emptied before and after the run. It must be a session pool (setup.json "postgres-session"):
# the Engine keeps session state such as advisory locks. Needs Bun for the reset.
source "$(dirname "${BASH_SOURCE[0]}")/../provider-suites/compose-teardown.sh"

qa_database_up() {
  local project="${1:?compose project is required}" results="${2:?results directory is required}"
  shift 2
  if [[ -n "${QA_EXTERNAL_DATABASE_URL:-}" ]]; then
    QA_DATABASE_MODE=external
    bun "$(dirname "${BASH_SOURCE[0]}")/reset-database.mjs" "$results/database-before.json"
    QA_DATABASE_URL=$QA_EXTERNAL_DATABASE_URL
    # The Engine's pg driver treats sslmode=require as verify-full, which rejects the managed
    # database's private CA. Ask for standard libpq semantics (encrypted, not verified).
    if [[ $QA_DATABASE_URL == *sslmode=require* && $QA_DATABASE_URL != *uselibpqcompat=* ]]; then
      QA_DATABASE_URL+='&uselibpqcompat=true'
    fi
  else
    QA_DATABASE_MODE=compose
    "$@" up -d --wait --wait-timeout 90 postgres
    QA_DATABASE_URL="postgres://subkit:${SUBKIT_DB_PASSWORD:?}@$("$@" port postgres 5432)/subkit"
  fi
  export QA_DATABASE_URL QA_DATABASE_MODE
}

qa_database_down() {
  local project="${1:?compose project is required}" evidence="${2:?evidence path is required}"
  shift 2
  if [[ "${QA_DATABASE_MODE:-}" == external ]]; then
    QA_PROVIDER_CLEANUP_VERIFIED=false QA_PROVIDER_REMAINING_RESOURCES=1
    if bun "$(dirname "${BASH_SOURCE[0]}")/reset-database.mjs" "$evidence"; then
      QA_PROVIDER_CLEANUP_VERIFIED=true QA_PROVIDER_REMAINING_RESOURCES=0
    fi
  else
    qa_provider_compose_teardown "$project" "$evidence" "$@"
  fi
}
