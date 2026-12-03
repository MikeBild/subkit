#!/usr/bin/env bash
# Shared, side-effect-bounded Compose teardown evidence for provider journey suites.
# Call after suite-specific logs have been collected:
#   qa_provider_compose_teardown "$project" "$evidence_json" "${compose[@]}"
# The function never exits the caller; callers retain their own result policy.
qa_provider_count_ids() {
  local value="$1" line count=0
  while IFS= read -r line; do
    [[ -n "$line" ]] && ((count += 1))
  done <<<"$value"
  QA_PROVIDER_COUNT=$count
}

qa_provider_compose_teardown() {
  local project="${1:?compose project is required}"
  local evidence="${2:?evidence path is required}"
  shift 2
  local down=0 output
  local containers=null volumes=null networks=null total=null
  local -a listing_errors=()

  "$@" down --volumes --remove-orphans >/dev/null 2>&1 || down=$?

  if output=$(docker ps -aq --filter "label=com.docker.compose.project=$project"); then
    qa_provider_count_ids "$output"
    containers=$QA_PROVIDER_COUNT
  else
    listing_errors+=(containers)
  fi
  if output=$(docker volume ls -q --filter "label=com.docker.compose.project=$project"); then
    qa_provider_count_ids "$output"
    volumes=$QA_PROVIDER_COUNT
  else
    listing_errors+=(volumes)
  fi
  if output=$(docker network ls -q --filter "label=com.docker.compose.project=$project"); then
    qa_provider_count_ids "$output"
    networks=$QA_PROVIDER_COUNT
  else
    listing_errors+=(networks)
  fi

  QA_PROVIDER_TEARDOWN_EXIT=$down
  QA_PROVIDER_REMAINING_CONTAINERS=$containers
  QA_PROVIDER_REMAINING_VOLUMES=$volumes
  QA_PROVIDER_REMAINING_NETWORKS=$networks
  QA_PROVIDER_CLEANUP_VERIFIED=false
  QA_PROVIDER_REMAINING_RESOURCES=null
  if (( down == 0 && ${#listing_errors[@]} == 0 )); then
    total=$((containers + volumes + networks))
    QA_PROVIDER_REMAINING_RESOURCES=$total
    QA_PROVIDER_CLEANUP_VERIFIED=true
  fi

  local errors_json="" name
  for name in "${listing_errors[@]}"; do
    errors_json+="${errors_json:+,}\"$name\""
  done
  mkdir -p "$(dirname "$evidence")"
  printf '{"compose_project":"%s","compose_down_exit":%s,"cleanup_verified":%s,"listing_errors":[%s],"remaining":{"containers":%s,"volumes":%s,"networks":%s},"remaining_project_resources":%s}\n' \
    "$project" "$QA_PROVIDER_TEARDOWN_EXIT" "$QA_PROVIDER_CLEANUP_VERIFIED" "$errors_json" \
    "$containers" "$volumes" "$networks" "$QA_PROVIDER_REMAINING_RESOURCES" >"$evidence"
}
