#!/usr/bin/env bash
set -euo pipefail
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/release-pin.sh"
umask 077
: "${QA_RUNTIME:?Supply a dedicated runtime with signed release assets.}"
: "${SUBKIT_IMAGE:?Supply the resolved signed release image reference.}"
[[ "$(uname -s)" == Linux && "${GITHUB_ACTIONS:-}" != true ]]
command -v ss >/dev/null
export QA_VERSION=$QA_PIN_VERSION QA_OIDC_ENGINE_MODE=binary
root=$(cd "$(dirname "$0")/../../.." && pwd)
cd "$root"
evidence="$QA_RUNTIME/evidence"
asset_dir="$root/qa/desktop/oidc-object-store"
source "$asset_dir/probe.sh"
source "$asset_dir/rustfs.sh"
openssl pkeyutl -verify -pubin -inkey "${QA_RELEASE_PUBLIC_KEY:-qa/release-public-key.pem}" -rawin \
  -in "$evidence/SHA256SUMS" -sigfile "$evidence/SHA256SUMS.sig" > "$evidence/portable-release-signature.txt"
jq -e --arg tag "$QA_PIN_TAG" --arg commit "$QA_PIN_COMMIT" '.tag==$tag and .product_commit==$commit' "$evidence/release.json" >/dev/null
for name in engine_linux_x64 subkit-linux-x64 docker-compose.yml; do
  signed_sha=$(awk -v name="$name" '$2==name {print $1}' "$evidence/SHA256SUMS")
  recorded_sha=$(jq -er --arg name "$name" '.asset_digests[$name]|sub("^sha256:";"")' "$evidence/release.json")
  target="$QA_RUNTIME/$name"
  [[ "$name" != docker-compose.yml ]] || target="$evidence/$name"
  [[ "$signed_sha" == "$recorded_sha" && "$signed_sha" == "$(rustfs_sha256 "$target")" ]]
  printf '%s  %s\n' "$signed_sha" "$name" >> "$evidence/portable-release-signature.txt"
done
[[ "$("$QA_RUNTIME/subkit-linux-x64" --version)" == "$QA_VERSION" ]]
scratch=$(mktemp -d "$QA_RUNTIME/rustfs.XXXXXXXX")
cleanup() {
  local status=$?
  if [[ -n "${RUSTFS_PID:-}" ]]; then
    kill "$RUSTFS_PID" 2>/dev/null || true
    wait "$RUSTFS_PID" 2>/dev/null || true
  fi
  local stopped=true
  if [[ -n "${QA_OIDC_S3_PORT:-}" ]] && ss -Hlt "sport = :$QA_OIDC_S3_PORT" | read -r _; then
    stopped=false
    status=1
  fi
  rm -rf "$scratch"
  jq -n --argjson stopped "$stopped" --argjson exit "$status" \
    '{listener_stopped:$stopped, scratch_removed:true, exit_code:$exit}' > "$evidence/portable-storage-cleanup.json"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
read -r QA_ENGINE_PORT QA_IDP_PORT QA_DB_PORT QA_OIDC_S3_PORT < <(python3 - <<'PY'
import socket
from contextlib import ExitStack
with ExitStack() as stack:
    sockets = [stack.enter_context(socket.socket()) for _ in range(4)]
    for item in sockets:
        item.bind(('127.0.0.1', 0))
    print(*(item.getsockname()[1] for item in sockets))
PY
)
export QA_ENGINE_PORT QA_IDP_PORT QA_DB_PORT QA_OIDC_S3_PORT
export QA_OIDC_S3_ACCESS="qa$(openssl rand -hex 10)" QA_OIDC_S3_SECRET="$(openssl rand -hex 24)"
prepare_rustfs "$scratch/archive"
cp "$scratch/archive/provenance.json" "$evidence/portable-storage-provenance.json"
if ! start_rustfs "$scratch"; then
  printf 'RustFS did not reach signed S3 readiness.\n' >&2
  python3 qa/evidence.py events < "$scratch/rustfs.log" > "$evidence/portable-storage-events.jsonl"
  exit 1
fi
ss -Hltpn "sport = :$QA_OIDC_S3_PORT" | awk -v port="$QA_OIDC_S3_PORT" '$4=="127.0.0.1:"port {found=1} END {exit !found}'
s3_roundtrip "$scratch" "$evidence/portable-storage-roundtrip.json"
export QA_OIDC_OBJECT_STORE=prestarted-loopback
bash qa/desktop/oidc-server-fixture/run.sh
jq -es 'any(.action=="preflight.object_store.ok")' "$evidence/desktop-oidc-engine.jsonl" >/dev/null
jq -es 'any(.event=="pkce_token_granted")' "$evidence/desktop-oidc-idp.jsonl" >/dev/null
jq -e '.confirmation.visible_heading=="Sign in to SubKit Desktop" and .confirmation.synthetic_account_visible and
  .confirmation.sign_in_button_visible and .confirmation.form_posts==0 and .cases[0].status=="passed"'   "$evidence/desktop-oidc-browser-preflight.json" >/dev/null
