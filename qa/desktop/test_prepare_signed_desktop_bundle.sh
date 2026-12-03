#!/usr/bin/env bash
# Managed-Linux mechanical preflight: mocked DMG commands only, no product asset.
set -euo pipefail
bash -n qa/desktop/configure-runtime-oidc.sh
bash -n qa/desktop/bundled-server-oidc-fixture.sh
bash -n qa/desktop/oidc-object-store/probe.sh
bash -n qa/desktop/oidc-object-store/rustfs.sh
bash -n qa/desktop/compile-native-drivers.sh
bash -n qa/desktop/post-login-menu-reopen.sh
python3 qa/desktop/post-login/validate-journeys.py >/dev/null
python3 qa/desktop/test-post-login-menu-reopen-contract.py >/dev/null
python3 qa/desktop/test-fixture-bound-workspace-readback.py >/dev/null
python3 qa/desktop/test-normal-signin-mouse-guard.py >/dev/null
bash -n qa/desktop/native-suite.sh
bash -n qa/desktop/quiet-hours-persistence.sh
bash qa/desktop/test-swift-syntax.sh
bash qa/desktop/test-object-store-failover.sh
# Real path: macOS mktemp returns /var/..., while the script records /private/var/...
root="$(cd "$(mktemp -d)" && pwd -P)"
cleanup() { rm -rf "$root"; }
trap cleanup EXIT
runtime="$root/runtime"
source="$root/source"
bin="$root/bin"
mkdir -p "$runtime" "$source/Sub Kit.app/Contents/Resources/local/postgres/bin" "$bin"
: > "$source/Sub Kit.app/Contents/Resources/local/engine"
: > "$source/Sub Kit.app/Contents/Resources/local/postgres/bin/postgres"
chmod +x "$source/Sub Kit.app/Contents/Resources/local/engine" "$source/Sub Kit.app/Contents/Resources/local/postgres/bin/postgres"
cat > "$bin/hdiutil" <<'SH'
#!/usr/bin/env bash
set -euo pipefail
if [[ "$1" == attach ]]; then
  while [[ "$1" != -mountpoint ]]; do shift; done
  cp -R "$QA_TEST_DMG_SOURCE/." "$2"
fi
SH
cat > "$bin/ditto" <<'SH'
#!/usr/bin/env bash
set -euo pipefail
cp -R "$1" "$2"
SH
cat > "$bin/codesign" <<'SH'
#!/usr/bin/env bash
set -euo pipefail
test "$1" = --verify
SH
cat > "$bin/PlistBuddy" <<'SH'
#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' 12.1.6
SH
cat > "$bin/release.sh" <<'SH'
#!/usr/bin/env bash
set -euo pipefail
: # pre-seeded mock disk image needs no download
SH
chmod +x "$bin"/*
env QA_RUNTIME="$runtime" QA_VERSION=12.1.6 QA_RELEASE_TAG=v12.1.6 \
  QA_TEST_DMG_SOURCE="$source" GITHUB_ENV="$root/env" \
  QA_HDIUTIL="$bin/hdiutil" QA_DITTO="$bin/ditto" QA_CODESIGN="$bin/codesign" \
  QA_PLISTBUDDY="$bin/PlistBuddy" QA_RELEASE_SCRIPT="$bin/release.sh" \
  bash qa/desktop/prepare-signed-desktop-bundle.sh
test -d "$runtime/Sub Kit.app"
grep -Fxq 'QA_DESKTOP_RELEASE_VERIFIED=true' "$root/env"
grep -Fxq "QA_DESKTOP_APP=$runtime/Sub Kit.app" "$root/env"
require_oidc_contract() {
  if ! grep -Fq -- "$1" "$2"; then
    printf 'Mocked Desktop OIDC contract missing: %s\n' "$3" >&2
    return 1
  fi
}
driver=qa/desktop/normal-desktop-signin.swift
labels=qa/desktop/normal-signin-navigation.json
require_oidc_contract 'waitForBrowserAction([.chooser, .issuer, .confirmation])' "$driver" 'fresh or already signed-in browser entry'
require_oidc_contract 'waitForBrowserAction([.issuer])' "$driver" 'chooser must advance to fixture issuer'
require_oidc_contract 'waitForBrowserAction([.confirmation])' "$driver" 'issuer must advance to Desktop consent'
require_oidc_contract 'oidcPage(document)' "$driver" 'browser action scoped to a classified fixture document'
require_oidc_contract 'candidates.count == 1' "$driver" 'exactly one browser control required'
require_oidc_contract 'Sign in with work account' "$labels" 'work-account chooser link'
require_oidc_contract 'Sign in with QA identity provider' "$labels" 'configured fixture provider link'
require_oidc_contract 'Continue as fixture user' "$labels" 'synthetic issuer button'
require_oidc_contract 'Sign in to SubKit Desktop' "$labels" 'Desktop consent heading'
grep -Fq 'systemOpenSubKitConsent' qa/desktop/normal-desktop-signin.swift
grep -Fq 'navigation-lifecycle) result=navigation-lifecycle.json' qa/desktop/native-suite.sh
grep -Fq 'native-normal-relaunch-lifecycle' qa/desktop/reviewed-batch.v1.json
grep -Fq 'desktop-accessibility-denied-is-inconclusive-not-pass' qa/desktop/navigation-tranche.v1.json
grep -Fq 'QA_DESKTOP_OBJECT_STORE:=seaweedfs' qa/desktop/bundled-server-oidc-fixture.sh
grep -Fq 'object_store_scope: "Desktop authentication fixture only; not S3 product certification."' qa/desktop/bundled-server-oidc-fixture.sh
grep -Fq 'source qa/desktop/oidc-object-store/rustfs.sh' qa/desktop/bundled-server-oidc-fixture.sh
grep -Fq 'QA_DESKTOP_OBJECT_STORE_RESOLVED' qa/desktop/bundled-server-oidc-fixture.sh
grep -Fq 'SUBKIT_ALLOW_MOCK=1' qa/desktop/bundled-server-oidc-fixture.sh
grep -Fq 'swiftc-frontend-parse' qa/desktop/compile-native-drivers.sh
grep -Fq 'desktop-menu-bar-reopen-signed-cockpit' qa/desktop/post-login-menu-reopen.swift
grep -Fq 'settings-quiet-hours-cross-midnight-persistence' qa/desktop/reviewed-batch.v1.json
grep -Fq 'quiet-hours-persistence.sh' qa/desktop/reviewed-batch.v1.json
printf '%s\n' 'bundle, authorization, and native navigation mocked preflight passed'
