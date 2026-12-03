#!/usr/bin/env bash
# One bounded, visible Desktop -> system browser -> OIDC -> callback journey.
set -euo pipefail
umask 077
: "${QA_RUNTIME:?}" "${QA_DESKTOP_NORMAL_LOGIN_ORIGIN:?}"
app=( "$QA_RUNTIME"/*.app )
[[ ${#app[@]} == 1 && -d "${app[0]}" ]] || { echo "exactly one signed app required" >&2; exit 2; }
origin="${QA_DESKTOP_NORMAL_LOGIN_ORIGIN}"
[[ "$origin" =~ ^http://(127\.0\.0\.1|localhost):[0-9]+$ ]] || { echo "only disposable loopback origin allowed" >&2; exit 2; }
fixture="$QA_RUNTIME/bundled-server-oidc"
QA_DESKTOP_OIDC_ISSUER_ORIGIN=$(cat "$fixture/idp-origin")
[[ "$QA_DESKTOP_OIDC_ISSUER_ORIGIN" =~ ^http://127\.0\.0\.1:[0-9]+$ ]]
export QA_DESKTOP_OIDC_ISSUER_ORIGIN
executable=$(/usr/libexec/PlistBuddy -c 'Print CFBundleExecutable' "${app[0]}/Contents/Info.plist")
private="$QA_RUNTIME/native-normal-server-signin"
profile="$private/profile"
mkdir -p "$private" "$QA_RUNTIME/evidence"
driver="$QA_RUNTIME/native-oidc-driver/driver"
test -x "$driver"
"$driver" --check-accessibility "$QA_RUNTIME/evidence/native-oidc-accessibility-before-ui.json"
receipt_args=("$profile" "$origin" "$QA_RUNTIME/evidence/normal-server-signin-receipt.json"
  --state "$private/receipt-state.json")
python3 qa/desktop/normal-server-signin-receipt.py "${receipt_args[@]}" --phase baseline \
  --expected-workspace "$QA_RUNTIME/bundled-server-oidc/expected-workspace.sha256"
"${app[0]}/Contents/MacOS/$executable" --user-data-dir="$profile" >"$private/first-launch.log" 2>&1 &
first_pid=$!
cleanup() {
  for pid in "${second_pid:-}" "${first_pid:-}"; do
    [[ -n "$pid" ]] && kill "$pid" 2>/dev/null || true
  done
  for pid in "${second_pid:-}" "${first_pid:-}"; do
    [[ -n "$pid" ]] && wait "$pid" 2>/dev/null || true
  done
  python3 qa/evidence.py cli < "$private/first-launch.log" > "$QA_RUNTIME/evidence/normal-server-signin-first-launch.log" || true
  # Count only fixed request classes. Never copy a log entry or URL.
  jq -Rs 'split("\n") | map(fromjson? // empty) | map(select(type == "object")) |
    def count($path; $method; $status):
      map(select(.action == "request.completed" and .path == $path and .method == $method and .status == $status)) | length;
    {desktop_start: count("/v1/identity/desktop-login/start";"GET";302),
     chooser_rendered: count("/v1/identity/login/start";"GET";200),
     browser_oidc_callback: count("/v1/identity/login/callback";"GET";302),
     desktop_consent_rendered: count("/v1/identity/desktop-login/confirm";"GET";200)}' \
    "$fixture/logs/engine.log" > "$QA_RUNTIME/evidence/normal-signin-engine-stages.json" || true
  jq -Rs 'split("\n") | map(fromjson? // empty) | map(select(type == "object" and .component == "qa_oidc_fixture")) |
    def count($event): map(select(.event == $event)) | length;
    {authorization_page_rendered: count("authorization_page_rendered"), pkce_token_granted: count("pkce_token_granted")}' \
    "$fixture/logs/idp.log" > "$QA_RUNTIME/evidence/normal-signin-idp-stages.json" || true
}
trap cleanup EXIT
"$driver" "$first_pid" "$origin" "$profile" "$QA_RUNTIME/evidence/normal-server-signin-visible.json" qa/desktop/normal-signin-navigation.json
visible_status="$(python3 - "$QA_RUNTIME/evidence/normal-server-signin-visible.json" <<'PY'
import json,sys
print(json.load(open(sys.argv[1])).get("status","inconclusive"))
PY
)"
if [[ "$visible_status" != observed_pending_relaunch ]]; then
  QA_DESKTOP_NORMAL_LOGIN_PROFILE="$profile" bash qa/desktop/normal-server-signin-fixture.sh
  exit 0
fi
python3 qa/desktop/normal-server-signin-receipt.py "${receipt_args[@]}" --phase callback \
  --visible "$QA_RUNTIME/evidence/normal-server-signin-visible.json"
kill "$first_pid" 2>/dev/null || true
wait "$first_pid" 2>/dev/null || true
python3 qa/desktop/normal-server-signin-receipt.py "${receipt_args[@]}" --phase relaunch
readback=(--runtime "$QA_RUNTIME" --profile "$profile" --origin "$origin" --state "$private/receipt-state.json")
producer=qa/desktop/fixture-bound-workspace-readback.py
challenge="$private/relaunch-challenge.json"
proof="$private/relaunch-readback.json"
python3 "$producer" arm "${readback[@]}" --output "$challenge"
"${app[0]}/Contents/MacOS/$executable" --user-data-dir="$profile" >"$private/relaunch.log" 2>&1 &
second_pid=$!
sleep 5
kill -0 "$second_pid"
relaunch_args=("$second_pid" "$origin" "$profile" "$QA_RUNTIME/evidence/normal-server-signin-visible.json" qa/desktop/normal-signin-navigation.json)
"$driver" "${relaunch_args[@]}" --record-relaunch
for _ in $(seq 1 15); do
  python3 "$producer" observe "${readback[@]}" --challenge "$challenge" \
    --context "$QA_RUNTIME/bundled-server-oidc/fixture-readback-context.json" --output "$proof"
  jq -e '.status == "verified"' "$proof" >/dev/null && break
  kill -0 "$second_pid" 2>/dev/null || break
  sleep 1
done
jq 'del(.challenge,.origin)' "$proof" > "$QA_RUNTIME/evidence/normal-server-signin-authenticated-readback.json"
export QA_DESKTOP_NORMAL_LOGIN_AUTHENTICATED_READBACK="$proof"
if ! QA_DESKTOP_NORMAL_LOGIN_PROFILE="$profile" bash qa/desktop/normal-server-signin-fixture.sh; then
  "$driver" "${relaunch_args[@]}" --snapshot-relaunch-failure
  exit 1
fi
if ! python3 -c 'import json,sys; sys.exit(json.load(open(sys.argv[1])).get("status") != "passed")'   "$QA_RUNTIME/evidence/normal-server-signin-receipt.json"; then
  "$driver" "${relaunch_args[@]}" --snapshot-relaunch-failure
fi
