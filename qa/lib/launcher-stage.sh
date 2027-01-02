#!/usr/bin/env bash
# A launcher that stops before its journey names the step and the error in the receipt
# (qa/cloud/stopped.py): the step from launcher.json, the error from its last line on stderr.

# qa_launcher_stage <output directory> <stage>: call it when the stage begins.
qa_launcher_stage() {
  printf '{"last_stage":"%s"}\n' "$2" >"$1/launcher.json"
}

# qa_engine_running <pid> <log>: ends the launcher when its Engine exited, with the reason from the
# Engine's own log.
qa_engine_running() {
  kill -0 "$1" 2>/dev/null && return
  echo "Engine exited before it was ready:" >&2
  tail -n 20 "$2" >&2
  # Its shutdown still logs after the reason, which is the fatal event.
  jq -Rr 'fromjson? | objects | select(.level == "fatal") | [.action, .msg, .error] | map(strings) | join(": ")' \
    "$2" | tail -n 1 >&2
  exit 1
}

# Everything the shell writes to stderr also goes to <file>, until qa_release_stderr.
qa_capture_stderr() {
  exec {qa_stderr}>&2 2> >(exec tee "$1" >&2)
  qa_stderr_copy=$!
}

# Returns when the file is complete. A process that still holds stderr delays it by 2 seconds at most.
qa_release_stderr() {
  [[ -n "${qa_stderr:-}" ]] || return 0
  exec 2>&"$qa_stderr" {qa_stderr}>&-
  qa_stderr=
  for _ in $(seq 1 20); do
    kill -0 "$qa_stderr_copy" 2>/dev/null || return 0
    sleep 0.1
  done
}
