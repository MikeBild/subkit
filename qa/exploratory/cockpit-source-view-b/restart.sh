#!/usr/bin/env bash
# Linux standalone comparison: retain the exact executable, environment, cwd and storage.
qa_sources_restart_engine() {
  local previous=$QA_ENGINE_PID cwd
  local -a engine_env engine_args
  cwd=$(readlink "/proc/$previous/cwd")
  mapfile -d '' -t engine_env < "/proc/$previous/environ"
  mapfile -d '' -t engine_args < "/proc/$previous/cmdline"
  [[ ${#engine_env[@]} -gt 0 && ${#engine_args[@]} -gt 0 ]]
  date -u +%Y-%m-%dT%H:%M:%S.%3NZ > "$QA_RUNTIME/restart-started"
  kill "$previous"
  wait "$previous" || true
  if kill -0 "$previous" 2>/dev/null; then return 1; fi
  (
    cd "$cwd"
    exec env -i "${engine_env[@]}" "${engine_args[@]}"
  ) <"$QA_RUNTIME/launcher.stdin" 9>&- >> "$QA_RUNTIME/engine.raw" 2>&1 &
  QA_ENGINE_PID=$!
  printf '{"launch_secret":"%s"}\n' "$(cat "$QA_LOCAL_LAUNCH")" >&9
  qa_launcher_wait_ready "$QA_BASE" "$QA_ENGINE_PID"
  jq -n --arg started "$(cat "$QA_RUNTIME/restart-started")" --arg finished "$(date -u +%Y-%m-%dT%H:%M:%S.%3NZ)" \
    --argjson before "$previous" --argjson after "$QA_ENGINE_PID" \
    '{started:$started,finished:$finished,previousPid:$before,measurementPid:$after,storagePreserved:true,environmentPreserved:true}' > "$QA_RESULTS/restart.json"
}
