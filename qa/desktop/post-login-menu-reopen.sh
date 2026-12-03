#!/usr/bin/env bash
# Use only the profile produced by this job's normal visible sign-in.
set -euo pipefail
umask 077
: "${QA_RUNTIME:?}"
origin="${QA_DESKTOP_NORMAL_LOGIN_ORIGIN:-}"
signin="$QA_RUNTIME/native-normal-server-signin"
private="$QA_RUNTIME/post-login-menu-reopen"
mkdir -p "$private" "$QA_RUNTIME/evidence"
profile="$signin/profile"
state="$signin/receipt-state.json"
initial="$signin/relaunch-readback.json"
challenge="$private/workspace-readback-challenge.json"
fresh="$private/workspace-readback.json"
out="$QA_RUNTIME/evidence/post-login-menu-reopen.json"
blocked() {
  jq -n --arg reason "$1" '{schema_version:1,cases:[{id:"desktop-menu-bar-reopen-signed-cockpit",status:"blocked",
    actual:{reason:$reason},evidence:[]}]}' > "$out"
  exit 0
}
[[ -n "$origin" ]] || blocked login_origin_unavailable
if ! jq -e '.schema_version == 2 and .status == "passed" and .authenticatedWorkspaceReadbackVerified == true' \
    "$QA_RUNTIME/evidence/normal-server-signin-receipt.json" >/dev/null 2>&1 \
    || ! jq -e '.status == "verified"' "$initial" >/dev/null 2>&1; then
  blocked verified_normal_signin_unavailable
fi
context="$QA_RUNTIME/bundled-server-oidc/fixture-readback-context.json"
[[ -d "$profile" && -s "$state" && -s "$context" ]] || blocked fixture_readback_prerequisites_unavailable
apps=("$QA_RUNTIME"/*.app)
[[ ${#apps[@]} == 1 && -f "${apps[0]}/Contents/Info.plist" ]] || blocked signed_app_unavailable
app="${apps[0]}"
executable=$(/usr/libexec/PlistBuddy -c 'Print CFBundleExecutable' "$app/Contents/Info.plist")
QA_NATIVE_STAGE=post-login-menu-reopen bash qa/desktop/compile-swift-driver.sh qa/desktop/post-login-menu-reopen.swift "$private/driver"
"$app/Contents/MacOS/$executable" --user-data-dir="$profile" >"$private/console" 2>&1 &
pid=$!
cleanup() {
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  python3 qa/evidence.py cli <"$private/console" >"$QA_RUNTIME/evidence/post-login-menu-reopen-console.log"
}
trap cleanup EXIT
"$private/driver" "$pid" "$QA_RUNTIME/evidence" "$initial" "$challenge"

if jq -e '.cases[0].actual.openSubKitMenuItemPressed == true' "$out" >/dev/null; then
  for _ in $(seq 1 15); do
    python3 qa/desktop/fixture-bound-workspace-readback.py observe --runtime "$QA_RUNTIME" \
      --profile "$profile" --origin "$origin" --state "$state" --challenge "$challenge" \
      --context "$context" --output "$fresh"
    jq -e '.status == "verified"' "$fresh" >/dev/null && break
    kill -0 "$pid" 2>/dev/null || break
    sleep 1
  done
  jq 'del(.challenge,.origin)' "$fresh" > "$QA_RUNTIME/evidence/post-login-menu-workspace-readback.json"
fi
python3 qa/desktop/post-login-menu-verdict.py "$out" "$initial" "$challenge" "$fresh"
