#!/usr/bin/env bash
# Materialize exactly one signed Desktop bundle for native fixtures without
# launching it. The copied bundle remains below QA_RUNTIME only.
set -euo pipefail
umask 077
: "${QA_RUNTIME:?}" "${QA_VERSION:?}" "${QA_RELEASE_TAG:?}"
hdiutil_bin="${QA_HDIUTIL:-hdiutil}"
ditto_bin="${QA_DITTO:-ditto}"
codesign_bin="${QA_CODESIGN:-/usr/bin/codesign}"
plistbuddy_bin="${QA_PLISTBUDDY:-/usr/libexec/PlistBuddy}"
release_script="${QA_RELEASE_SCRIPT:-qa/release.sh}"
runtime="$(cd "$QA_RUNTIME" && pwd -P)"
mkdir -p "$runtime/evidence" "$runtime/mount"
mount="$runtime/mount"
cleanup() { "$hdiutil_bin" detach "$mount" >/dev/null 2>&1 || true; }
trap cleanup EXIT
bash "$release_script" subkit-desktop-mac-arm64.dmg
"$hdiutil_bin" attach -readonly -nobrowse -mountpoint "$mount" "$runtime/subkit-desktop-mac-arm64.dmg" >/dev/null
apps=( "$mount"/*.app )
[[ ${#apps[@]} == 1 && -d "${apps[0]}" ]] || { echo "expected exactly one app on verified DMG" >&2; exit 2; }
app="$runtime/$(basename "${apps[0]}")"
[[ ! -e "$app" ]] || { echo "refuse to overwrite an existing app" >&2; exit 2; }
"$ditto_bin" "${apps[0]}" "$app"
"$codesign_bin" --verify --deep --strict "$app"
version=$("$plistbuddy_bin" -c 'Print CFBundleShortVersionString' "$app/Contents/Info.plist")
[[ "$version" == "$QA_VERSION" ]] || { echo "signed app version mismatch" >&2; exit 2; }
engine="$app/Contents/Resources/local/engine"
postgres="$app/Contents/Resources/local/postgres/bin/postgres"
[[ -x "$engine" && -x "$postgres" ]] || { echo "signed bundle missing local engine or PostgreSQL" >&2; exit 2; }
python3 - "$runtime/evidence/signed-desktop-bundle.json" "$version" <<'PY'
import json, sys
from pathlib import Path
Path(sys.argv[1]).write_text(json.dumps({
  "status": "verified",
  "release_version": sys.argv[2],
  "bundle_path_scoped": True,
  "code_signature_verified": True,
  "local_engine_present": True,
  "local_postgres_present": True
}, indent=2) + "\n")
PY
printf 'QA_DESKTOP_RELEASE_VERIFIED=true\n' >> "$GITHUB_ENV"
printf 'QA_DESKTOP_APP=%s\n' "$app" >> "$GITHUB_ENV"
