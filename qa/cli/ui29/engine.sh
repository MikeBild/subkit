#!/usr/bin/env bash
# Stops and starts the launcher's Engine on behalf of a journey (source it after qa/lib/launcher.sh, never execute it).
#   ui29_engine_remember                 keeps the running Engine's executable, environment and working directory
#   ui29_serve_engine <journey command>  runs the journey as a coprocess and serves its requests until it ends
# The journey writes one request per line to stdout and reads one JSON reply per line from stdin:
#   stop          SIGTERM, then the Engine's own exit      {"pid","exit","forced"}
#   start [root]  the remembered Engine, optionally with another OBJECT_STORAGE_ROOT, until it is ready, has ended or
#                 the limit is over                        {"pid","ready","exit"}
# Only a parent can read an exit code, and this shell is the Engine's parent. Limits in seconds: UI29_STOP_SECONDS
# (longer than the Engine's own 140-second limit for a graceful shutdown) and UI29_START_SECONDS.

ui29_engine_remember() {
  UI29_ENGINE_CWD=$(readlink "/proc/$QA_ENGINE_PID/cwd")
  mapfile -d '' -t UI29_ENGINE_ENV < "/proc/$QA_ENGINE_PID/environ"
  mapfile -d '' -t UI29_ENGINE_ARGS < "/proc/$QA_ENGINE_PID/cmdline"
  [[ ${#UI29_ENGINE_ENV[@]} -gt 0 && ${#UI29_ENGINE_ARGS[@]} -gt 0 ]]
}

ui29_engine_stop() {
  local pid=$QA_ENGINE_PID exit=0 forced=false deadline=$((SECONDS + ${UI29_STOP_SECONDS:-155}))
  kill -TERM "$pid" 2>/dev/null || true
  while kill -0 "$pid" 2>/dev/null; do
    if (( SECONDS >= deadline )); then
      forced=true
      kill -KILL "$pid" 2>/dev/null || true
      break
    fi
    sleep 0.1
  done
  wait "$pid" 2>/dev/null || exit=$?
  # An ended Engine must not be killed again by the launcher's cleanup: its process id may belong to someone else.
  QA_ENGINE_PID=
  printf '{"pid":%d,"exit":%d,"forced":%s}\n' "$pid" "$exit" "$forced"
}

ui29_engine_start() {
  # A start that ran into its limit leaves a process behind; never run two Engines at once.
  if [[ -n "$QA_ENGINE_PID" ]]; then ui29_engine_stop >/dev/null; fi
  local root=${1:-} exit=null ready=false deadline=$((SECONDS + ${UI29_START_SECONDS:-60}))
  # Later assignments win, so the other root replaces the remembered one.
  local -a engine_env=("${UI29_ENGINE_ENV[@]}" ${root:+"OBJECT_STORAGE_ROOT=$root"})
  # A new pipe for every start: a refused Engine may leave its launch secret unread.
  rm -f -- "$QA_RUNTIME/launcher.stdin"
  mkfifo -m 600 "$QA_RUNTIME/launcher.stdin"
  exec 9<>"$QA_RUNTIME/launcher.stdin"
  (
    cd "$UI29_ENGINE_CWD"
    exec env -i "${engine_env[@]}" "${UI29_ENGINE_ARGS[@]}"
  ) <"$QA_RUNTIME/launcher.stdin" 9>&- 7<&- 8>&- >> "$QA_RUNTIME/engine.raw" 2>&1 &
  QA_ENGINE_PID=$!
  local pid=$QA_ENGINE_PID
  printf '{"launch_secret":"%s"}\n' "$(cat "$QA_LOCAL_LAUNCH")" >&9
  while (( SECONDS < deadline )); do
    if curl -fsS "$QA_BASE/ready" >/dev/null 2>&1; then ready=true; break; fi
    if ! kill -0 "$pid" 2>/dev/null; then
      exit=0
      wait "$pid" 2>/dev/null || exit=$?
      QA_ENGINE_PID=
      break
    fi
    sleep 0.2
  done
  printf '{"pid":%d,"ready":%s,"exit":%s}\n' "$pid" "$ready" "$exit"
}

ui29_serve_engine() {
  local action root status=0
  coproc UI29_JOURNEY { exec "$@"; }
  QA_FIXTURE_PID=$UI29_JOURNEY_PID
  exec 7<&"${UI29_JOURNEY[0]}" 8>&"${UI29_JOURNEY[1]}"
  while read -r action root <&7; do
    case "$action" in
      stop) ui29_engine_stop >&8 ;;
      start) ui29_engine_start "$root" >&8 ;;
      *) echo "Unknown Engine request: $action" >&2; return 2 ;;
    esac
  done
  exec 7<&- 8>&-
  wait "$QA_FIXTURE_PID" || status=$?
  QA_FIXTURE_PID=
  return "$status"
}
