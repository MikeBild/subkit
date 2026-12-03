#!/usr/bin/env bash
# Finalize evidence from a *normal*, visible Desktop browser sign-in.
# Provisioning and browser confirmation are intentionally separate: this script
# never supplies an account, password, code, PKCE verifier, callback, or cookie.
set -euo pipefail
umask 077

: "${QA_RUNTIME:?isolated hosted runner directory required}"
: "${QA_DESKTOP_NORMAL_LOGIN_ORIGIN:?single disposable loopback engine origin required}"
: "${QA_DESKTOP_NORMAL_LOGIN_PROFILE:?exact disposable Desktop user-data directory required}"

[[ $(uname -s) == Darwin && $(uname -m) == arm64 ]]
runtime=$(cd "$QA_RUNTIME" && pwd -P)
profile=$(cd "$QA_DESKTOP_NORMAL_LOGIN_PROFILE" && pwd -P)
case "$profile" in "$runtime"/*) ;; *) echo "profile must remain scoped below QA_RUNTIME" >&2; exit 2 ;; esac

proof=()
if [[ -n "${QA_DESKTOP_NORMAL_LOGIN_AUTHENTICATED_READBACK:-}" ]]; then
  case "$QA_DESKTOP_NORMAL_LOGIN_AUTHENTICATED_READBACK" in
    "$runtime"/native-normal-server-signin/*)
      proof=(--authenticated-readback "$QA_DESKTOP_NORMAL_LOGIN_AUTHENTICATED_READBACK") ;;
    *) echo "authenticated readback must be owned by this fixture" >&2; exit 2 ;;
  esac
fi
python3 qa/desktop/normal-server-signin-receipt.py \
  "$profile" "$QA_DESKTOP_NORMAL_LOGIN_ORIGIN" \
  "$QA_RUNTIME/evidence/normal-server-signin-receipt.json" \
  --state "$runtime/native-normal-server-signin/receipt-state.json" \
  --readback-challenge "$runtime/native-normal-server-signin/relaunch-challenge.json" \
  ${proof[@]+"${proof[@]}"}

status=$(python3 - "$QA_RUNTIME/evidence/normal-server-signin-receipt.json" <<'PY'
import json, sys
print(json.load(open(sys.argv[1]))["status"])
PY
)
python3 qa/spec-result.py \
  --case desktop-normal-server-sign-in \
  --title "Member signs Desktop into a disposable server" \
  --step browser-pkce-callback-and-session-readback \
  --action "Use the signed Desktop UI to connect to the disposable server, open the system browser, and confirm the device sign-in" \
  --expected "A clean disposable profile gains an installation after normal browser confirmation and the relaunched session authenticates to the expected workspace" \
  --actual "A sanitized normal-sign-in receipt was recorded with status: $status." \
  --status "$status" \
  --evidence "normal-server-signin-receipt.json"

# Read the documented own-installations endpoint inside the already
# authenticated *browser* through visible accessibility UI. The signed Desktop
# profile is used only as the private expected installation correlation.
inventory="$QA_RUNTIME/evidence/browser-device-inventory.json"
if [[ "$status" == passed && -x "$QA_RUNTIME/native-oidc-driver/browser-device-inventory" ]]; then
  "$QA_RUNTIME/native-oidc-driver/browser-device-inventory" \
    "$QA_DESKTOP_NORMAL_LOGIN_ORIGIN" "$profile" "$inventory" || true
fi

# A separate post-sign-in business assertion.  It does not drive or alter the
# normal login.  Missing private fixture proof stays inconclusive so a setup
# failure cannot be misreported as a Desktop product failure.
binding_args=(
  --runtime "$runtime"
  --normal-receipt "$QA_RUNTIME/evidence/normal-server-signin-receipt.json"
  --signin-state "$runtime/native-normal-server-signin/receipt-state.json"
  --output "$QA_RUNTIME/evidence/desktop-device-binding.json"
)
if [[ -n "${QA_DESKTOP_NORMAL_LOGIN_AUTHENTICATED_READBACK:-}" ]]; then
  binding_args+=(--authenticated-readback "$QA_DESKTOP_NORMAL_LOGIN_AUTHENTICATED_READBACK")
fi
if [[ -f "$inventory" ]]; then
  binding_args+=(--browser-inventory "$inventory")
fi
python3 qa/desktop/device-binding-after-signin.py "${binding_args[@]}"
binding_status=$(python3 - "$QA_RUNTIME/evidence/desktop-device-binding.json" <<'PY'
import json, sys
print(json.load(open(sys.argv[1], encoding="utf-8")).get("status", "inconclusive"))
PY
)
python3 qa/spec-result.py \
  --case desktop-device-binding-after-normal-sign-in \
  --title "Member reopens the correct bound Desktop workspace" \
  --step visible-browser-device-inventory-and-fresh-cockpit-readback \
  --action "After normal signed Desktop browser sign-in, visibly open the documented own-device inventory, then relaunch the same disposable profile and load Cockpit." \
  --expected "The browser inventory contains the exact callback-created desktop installation; independent server readback binds it to the fixture member and expected workspace after relaunch." \
  --actual "A sanitized device-binding receipt was recorded with status: $binding_status." \
  --status "$binding_status" \
  --evidence "desktop-device-binding.json"
