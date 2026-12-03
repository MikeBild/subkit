#!/usr/bin/env bash
set -euo pipefail
umask 077
export QA_RUNTIME=${QA_RUNTIME:-"$PWD/.runtime"}
# Every step prints a progress line and every wait is bounded: a hanging helper or an
# app that ignores SIGTERM (for example while it downloads or installs an update) fails
# this script within minutes instead of silently consuming the whole macOS job.
step_started=$SECONDS
# Progress goes to stderr so it never mixes into redirected command output.
log() { printf '[desktop.sh +%ss] %s\n' "$((SECONDS - step_started))" "$*" >&2; }
# alive <pid>: running and not a zombie (kill -0 also succeeds for an unreaped exited child).
alive() {
  local state
  state=$(ps -o stat= -p "$1" 2>/dev/null) || return 1
  [[ -n "$state" && "$state" != Z* ]]
}
# bounded <seconds> <label> <command...>: run the command with a hard limit, then TERM and KILL it.
bounded() {
  local limit=$1 label=$2 cmd watchdog rc=0
  shift 2
  log "$label (limit ${limit}s)"
  # The explicit <&0 keeps a redirected stdin; without it bash gives async commands /dev/null.
  "$@" <&0 &
  cmd=$!
  (
    for ((t=0; t<limit*5; t++)); do
      kill -0 "$cmd" 2>/dev/null || exit 0
      sleep 0.2
    done
    kill -TERM "$cmd" 2>/dev/null
    for ((t=0; t<25; t++)); do
      kill -0 "$cmd" 2>/dev/null || exit 0
      sleep 0.2
    done
    kill -KILL "$cmd" 2>/dev/null
  ) >/dev/null 2>&1 </dev/null &
  watchdog=$!
  wait "$cmd" || rc=$?
  wait "$watchdog" 2>/dev/null || true
  if (( rc != 0 )); then
    log "$label failed or exceeded ${limit}s (exit $rc)"
  else
    log "$label done"
  fi
  return "$rc"
}
mkdir -p "$QA_RUNTIME/evidence" "$QA_RUNTIME/mount" "$QA_RUNTIME/profile"
[[ $(uname -m) == arm64 ]]
profile="$QA_RUNTIME/profile"
# Tagged Desktop calls app.getPath("logs") before app.setName(). Electron's
# documented macOS default is ~/Library/Logs/<productName>; the tagged package
# sets productName to SubKit.  Do not repurpose HOME: snapshot the exact
# account path and later retain only bytes written after this launch.
log_dir="$HOME/Library/Logs/SubKit"
baseline="$QA_RUNTIME/desktop-startup-log-baseline.json"
bounded 30 "Snapshot the Desktop log baseline" python3 qa/desktop/snapshot-startup-logs.py --log-dir "$log_dir" --output "$baseline"
# A reused profile could contain an old connection record or old startup log.
# Refuse it rather than allowing a prior invocation to prove this one.
if [[ -n $(find "$profile" -mindepth 1 -print -quit) ]]; then
  echo "Desktop startup requires an empty isolated profile" >&2
  exit 2
fi
bounded 300 "Verify the signed DMG" bash qa/release.sh subkit-desktop-mac-arm64.dmg
mount="$QA_RUNTIME/mount"
pid=
app=
# Stop the app under test: SIGTERM, a bounded grace period, then SIGKILL for the main
# process and every helper started from the copied bundle (renderers, updater, ShipIt).
stop_app() {
  [[ -n "$pid" ]] || return 0
  log "Stopping SubKit Desktop (PID $pid)"
  kill -TERM "$pid" 2>/dev/null || true
  local i
  for ((i=0; i<15; i++)); do
    alive "$pid" || break
    sleep 1
  done
  if alive "$pid"; then
    log "SubKit Desktop ignored SIGTERM for 15s; sending SIGKILL"
    kill -KILL "$pid" 2>/dev/null || true
  fi
  if [[ -n "$app" ]]; then
    pkill -KILL -f "$app/Contents/" 2>/dev/null || true
  fi
  for ((i=0; i<10; i++)); do
    alive "$pid" || break
    sleep 1
  done
  # Reap the child only once it has exited, so this wait can never block.
  alive "$pid" || wait "$pid" 2>/dev/null || true
  log "SubKit Desktop stopped"
}
collect() {
  stop_app
  # Preserve no global log body: collector compares the pre-launch file
  # identities and offsets, then redacts only post-launch bytes.
  bounded 60 "Collect the post-launch Desktop log delta" python3 qa/desktop/collect-startup-logs.py \
    --log-dir "$log_dir" \
    --baseline "$baseline" \
    --events "$QA_RUNTIME/evidence/desktop-events.jsonl" \
    --source-output "$QA_RUNTIME/evidence/desktop-startup-log-sources.json" \
    --pid "$pid" \
    --exclusive-main-pid "$pid"
  if [[ -f "$QA_RUNTIME/desktop.raw" ]]; then
    bounded 60 "Redact the Desktop console output" python3 qa/evidence.py cli < "$QA_RUNTIME/desktop.raw" > "$QA_RUNTIME/evidence/desktop-console.log" || true
    rm "$QA_RUNTIME/desktop.raw"
  fi
  bounded 60 "Detach the DMG" hdiutil detach "$mount" >/dev/null || bounded 30 "Force-detach the DMG" hdiutil detach -force "$mount" >/dev/null || true
}
bounded 120 "Attach the DMG" hdiutil attach -readonly -nobrowse -mountpoint "$mount" "$QA_RUNTIME/subkit-desktop-mac-arm64.dmg" >/dev/null
trap collect EXIT
apps=("$mount"/*.app)
[[ ${#apps[@]} == 1 && -d "${apps[0]}" ]]
app="$QA_RUNTIME/$(basename "${apps[0]}")"
bounded 180 "Copy the signed app" ditto "${apps[0]}" "$app"
bounded 180 "Verify the code signature" codesign --verify --deep --strict "$app"
plist="$app/Contents/Info.plist"
version=$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$plist")
executable=$(/usr/libexec/PlistBuddy -c 'Print CFBundleExecutable' "$plist")
[[ "$version" == "$QA_VERSION" ]]
log "Signed SubKit Desktop $version copied to $app"
bounded 240 "Compile the startup window driver" bash qa/desktop/compile-swift-driver.sh qa/desktop/startup-window.swift "$QA_RUNTIME/startup-window"
# A concurrent SubKit main process could append to the same account log. Refuse
# the run before launch rather than attributing its events to this PID.
if pgrep -x "$executable" >/dev/null 2>&1; then
  echo "Refusing startup evidence while another Desktop main process is running" >&2
  exit 2
fi
"$app/Contents/MacOS/$executable" --user-data-dir="$profile" > "$QA_RUNTIME/desktop.raw" 2>&1 &
pid=$!
log "Started SubKit Desktop (PID $pid); observing it for 30s"
for ((i=0; i<30; i++)); do
  if ! alive "$pid"; then
    echo "SubKit Desktop exited during startup" >&2
    exit 1
  fi
  sleep 1
done
# A live process alone is insufficient: the visible native window must belong to
# this exact PID before logs are collected and the app is terminated.
bounded 60 "Check the visible window of PID $pid" "$QA_RUNTIME/startup-window" "$pid" "$QA_RUNTIME/evidence/desktop-startup-window.json"
desktop_pids=$(pgrep -x "$executable" || true)
if [[ "$desktop_pids" != "$pid" ]]; then
  echo "Desktop main process exclusivity cannot be established" >&2
  exit 1
fi
collect
trap - EXIT
bounded 60 "Verify the startup events" python3 qa/desktop/verify-startup-events.py \
  --log-dir "$log_dir" \
  --events "$QA_RUNTIME/evidence/desktop-events.jsonl" \
  --sources "$QA_RUNTIME/evidence/desktop-startup-log-sources.json" \
  --output "$QA_RUNTIME/evidence/desktop-startup-events.json"
printf 'Signed SubKit Desktop %s was still running after 30 seconds; its current PID then owned a visible window and its process-bound Electron log delta recorded connection startup events on arm64\n' "$version" |
  tee "$QA_RUNTIME/evidence/desktop-launch.log"
bounded 60 "Record the startup result" python3 qa/spec-result.py \
  --case desktop-release-startup \
  --title "Desktop user opens the signed release" \
  --step signed-app-launch \
  --action "Mount the $QA_RELEASE_TAG ARM64 DMG and start the copied signed application" \
  --expected "The release signature verifies, after 30 seconds the current PID owns a visible window, and the process-bound post-launch Electron log delta records connection startup" \
  --actual "Signature verified; current-PID visible-window and process-bound log-delta startup-event receipts passed for version $version" \
  --status passed \
  --evidence "desktop-launch.log; desktop-events.jsonl; desktop-startup-log-sources.json; desktop-startup-window.json; desktop-startup-events.json"
log "First start observed"
