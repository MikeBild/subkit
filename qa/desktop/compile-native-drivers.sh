#!/usr/bin/env bash
# Strict macOS compiler gate. It runs before a paid native UI batch and produces
# only an aggregate receipt; compiler diagnostics remain in the job log.
set -euo pipefail
: "${QA_RUNTIME:?job-scoped runtime is required}"
[[ "$(uname -s)" == Darwin ]] || {
  echo "Native Swift compiler gate requires macOS." >&2
  exit 2
}
command -v swiftc >/dev/null 2>&1 || {
  echo "swiftc is unavailable on the hosted macOS runner." >&2
  exit 2
}
mkdir -p "$QA_RUNTIME/evidence"
result="$(bash qa/desktop/test-swift-syntax.sh)"
[[ "$result" == *'"status":"passed"'* ]] || {
  echo "Native Swift parser did not pass." >&2
  exit 1
}
mkdir -p "$QA_RUNTIME/native-oidc-driver"
driver="$QA_RUNTIME/native-oidc-driver/driver"
QA_NATIVE_STAGE=oidc-compiler bash qa/desktop/compile-swift-driver.sh qa/desktop/normal-desktop-signin.swift "$driver"
QA_NATIVE_STAGE=oidc-compiler bash qa/desktop/compile-swift-driver.sh qa/desktop/browser-device-inventory.swift "$QA_RUNTIME/native-oidc-driver/browser-device-inventory"
printf '%s\n' '{"status":"passed","gate":"swiftc-frontend-parse-and-typecheck","typechecked":["normal-desktop-signin.swift","browser-device-inventory.swift"]}' \
  > "$QA_RUNTIME/evidence/native-swift-compile.json"
