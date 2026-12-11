#!/usr/bin/env bash
# Object storage for a multi-user (server) Engine in one launcher run (source it, never execute it).
# A server Engine refuses the filesystem store (preflight filesystem_store_needs_local_mode).
#
#   qa_object_store_up "$QA_RESULTS"        sets QA_OBJECT_STORAGE_ENV (Engine variables) and QA_OBJECT_STORAGE_MODE
#   qa_object_store_down "$QA_RESULTS/object-store-teardown.json"
#
# Default (runners with Docker): the release's Compose MinIO (`object-store`, `object-store-init`) in the
# launcher's Compose project (QA_LAUNCHER_COMPOSE, extended by a loopback port file), removed with it.
# QA_EXTERNAL_OBJECT_STORAGE_ENDPOINT set (jobs without Docker): that S3-compatible bucket
# (QA_EXTERNAL_OBJECT_STORAGE_BUCKET, _ACCESS_KEY_ID, _SECRET_ACCESS_KEY, optional _REGION), emptied
# before and after the run. Needs Bun for the reset.

source "$(dirname "${BASH_SOURCE[0]}")/compose-object-store-secret.sh"

qa_object_store_up() {
  local results="${1:?results directory is required}"
  local endpoint bucket=subkit access=subkit secret region=us-east-1
  if [[ -n "${QA_EXTERNAL_OBJECT_STORAGE_ENDPOINT:-}" ]]; then
    QA_OBJECT_STORAGE_MODE=external
    bun "$(dirname "${BASH_SOURCE[0]}")/reset-bucket.mjs" "$results/object-store-before.json"
    endpoint=$QA_EXTERNAL_OBJECT_STORAGE_ENDPOINT bucket=${QA_EXTERNAL_OBJECT_STORAGE_BUCKET:?}
    access=${QA_EXTERNAL_OBJECT_STORAGE_ACCESS_KEY_ID:?} secret=${QA_EXTERNAL_OBJECT_STORAGE_SECRET_ACCESS_KEY:?}
    region=${QA_EXTERNAL_OBJECT_STORAGE_REGION:-us-east-1}
  else
    QA_OBJECT_STORAGE_MODE=compose
    printf '%s\n' 'services:' '  object-store:' '    ports:' '      - "127.0.0.1::9000"' > "$QA_RUNTIME/object-store-ports.yml"
    if [[ ${QA_COMPOSE_OBJECT_STORE_NO_PROXY:-0} == 1 ]]; then
      cat >> "$QA_RUNTIME/object-store-ports.yml" <<'YAML'
    environment: &local
      HTTP_PROXY: ""
      HTTPS_PROXY: ""
      ALL_PROXY: ""
      http_proxy: ""
      https_proxy: ""
      all_proxy: ""
      NO_PROXY: localhost,127.0.0.1,object-store
      no_proxy: localhost,127.0.0.1,object-store
  object-store-init:
    environment: *local
YAML
    fi
    QA_LAUNCHER_COMPOSE+=(-f "$QA_RUNTIME/object-store-ports.yml")
    "${QA_LAUNCHER_COMPOSE[@]}" up -d --wait --wait-timeout 180 object-store
    "${QA_LAUNCHER_COMPOSE[@]}" run --rm --no-deps object-store-init
    secret=$(qa_compose_object_store_secret "${QA_LAUNCHER_COMPOSE[@]}")
    endpoint="http://$("${QA_LAUNCHER_COMPOSE[@]}" port object-store 9000)"
  fi
  QA_OBJECT_STORAGE_ENV=(OBJECT_STORAGE_BACKEND=s3 OBJECT_STORAGE_ENDPOINT="$endpoint" OBJECT_STORAGE_REGION="$region" OBJECT_STORAGE_BUCKET="$bucket"
    OBJECT_STORAGE_ACCESS_KEY_ID="$access" OBJECT_STORAGE_SECRET_ACCESS_KEY="$secret" OBJECT_STORAGE_PATH_STYLE=true)
  export QA_OBJECT_STORAGE_MODE
}

# Compose MinIO goes with the Compose project (qa_database_down); this only adds evidence, and removes
# the project itself when the database was external and the bucket was not.
qa_object_store_down() {
  local evidence="${1:?evidence path is required}"
  case "${QA_OBJECT_STORAGE_MODE:-}" in
    external) bun "$(dirname "${BASH_SOURCE[0]}")/reset-bucket.mjs" "$evidence" ;;
    compose)
      if [[ "${QA_DATABASE_MODE:-}" == external ]]; then
        qa_provider_compose_teardown "$QA_LAUNCHER_PROJECT" "$evidence" "${QA_LAUNCHER_COMPOSE[@]}"
        [[ $QA_PROVIDER_CLEANUP_VERIFIED == true && $QA_PROVIDER_REMAINING_RESOURCES == 0 ]]
      else
        printf '%s\n' '{"object_storage":"compose","removed_with":"teardown.json"}' > "$evidence"
      fi ;;
    *) printf '%s\n' '{"object_storage_started":false}' > "$evidence" ;;
  esac
}
