#!/usr/bin/env bash
# Run only in an ephemeral managed Linux worker after qa/release.py has resolved
# a signed published release. It makes no public ingress and removes all state.
set -euo pipefail
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/lib/compose-object-store-secret.sh"

: "${QA_RUNTIME:?set QA_RUNTIME to a job-scoped directory}"
: "${QA_VERSION:?release.py prepare must set QA_VERSION}"
: "${SUBKIT_IMAGE:?release.py prepare must set the verified engine image digest}"
readonly QA_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "${QA_ROOT}"
if [ "${GITHUB_ACTIONS:-}" = true ]; then
  echo "Run this preflight only on the managed Linux fixture." >&2
  exit 2
fi
readonly FIXTURE_DIR="${QA_RUNTIME}/desktop-oidc-server"
readonly RELEASE_COMPOSE="${QA_RUNTIME}/evidence/docker-compose.yml"
readonly ENGINE_PORT="${QA_ENGINE_PORT:-38130}"
readonly S3_PORT="${QA_OIDC_S3_PORT:-38133}"
readonly IDP_PORT="${QA_IDP_PORT:-38131}"
readonly ENGINE_ORIGIN="http://127.0.0.1:${ENGINE_PORT}"
readonly IDP_ORIGIN="http://127.0.0.1:${IDP_PORT}"
readonly PROJECT="qa-oidc-${GITHUB_RUN_ID:-manual}-${RANDOM}"
case "${QA_OIDC_ENGINE_MODE:-image}" in image|binary) ;; *) exit 2 ;; esac
readonly OBJECT_STORE_MODE="${QA_OIDC_OBJECT_STORE:-compose}"
s3_access=subkit
s3_secret=
case "$OBJECT_STORE_MODE" in
  compose) ;;
  prestarted-loopback)
    [[ "${QA_OIDC_ENGINE_MODE:-image}" == binary ]]
    [[ "$S3_PORT" =~ ^[1-9][0-9]{3,4}$ ]] && (( S3_PORT >= 1024 && S3_PORT <= 65535 ))
    s3_access="${QA_OIDC_S3_ACCESS:?}"
    s3_secret="${QA_OIDC_S3_SECRET:?}"
    ;;
  *) echo "Unsupported object-store mode." >&2; exit 2 ;;
esac
readonly EMAIL="desktop-fixture@example.test"

case "$(uname -s)" in Linux) ;; *) echo "This fixture is Linux-only." >&2; exit 2 ;; esac
[ -f "${RELEASE_COMPOSE}" ] || { echo "Missing signed release Compose material." >&2; exit 2; }
command -v docker >/dev/null
command -v node >/dev/null
command -v curl >/dev/null
command -v jq >/dev/null
cli="${QA_RUNTIME}/subkit-linux-x64"
cli_digest=$(jq -er '.asset_digests["subkit-linux-x64"] | select(test("^sha256:[a-f0-9]{64}$")) | sub("^sha256:";"")' "${QA_RUNTIME}/evidence/release.json")
printf '%s  %s\n' "$cli_digest" "$cli" | sha256sum --check
test -x "$cli"
rm -f "${QA_RUNTIME}/evidence"/desktop-oidc-{browser-preflight,teardown}.json \
  "${QA_RUNTIME}/evidence"/desktop-oidc-{engine,idp}.jsonl
mkdir -p "${FIXTURE_DIR}/evidence"
rm -f "${FIXTURE_DIR}/evidence/browser-preflight.json"
chmod 700 "${FIXTURE_DIR}"
umask 077

cat >"${FIXTURE_DIR}/loopback.yml" <<EOF
x-project-local: &project-local
  HTTP_PROXY: ""
  HTTPS_PROXY: ""
  ALL_PROXY: ""
  http_proxy: ""
  https_proxy: ""
  all_proxy: ""
  NO_PROXY: localhost,127.0.0.1,postgres,object-store
  no_proxy: localhost,127.0.0.1,postgres,object-store
services:
  object-store:
    environment: *project-local
    ports:
      - "127.0.0.1:${S3_PORT}:9000"
  object-store-init:
    environment: *project-local
EOF
compose=(docker compose --project-name "${PROJECT}" -f "${RELEASE_COMPOSE}" -f "${FIXTURE_DIR}/loopback.yml")
source qa/provider-suites/compose-teardown.sh

cleanup() {
  local status=$?
  if [ -n "${ENGINE_PID:-}" ]; then
    kill "${ENGINE_PID}" 2>/dev/null || true
    wait "${ENGINE_PID}" 2>/dev/null || true
  fi
  [ -n "${ENGINE_CID:-}" ] && docker rm -f "${ENGINE_CID}" >/dev/null 2>&1 || true
  if [ -n "${IDP_PID:-}" ]; then
    kill "${IDP_PID}" 2>/dev/null || true
    wait "${IDP_PID}" 2>/dev/null || true
  fi
  qa_provider_compose_teardown "${PROJECT}" "${QA_RUNTIME}/evidence/desktop-oidc-teardown.json" "${compose[@]}"
  if [[ -s "${FIXTURE_DIR}/engine.log" ]]; then
    jq -Rs 'split("\n") | map(fromjson? // empty) | {
      setup_requests: ([.[] | objects | select(.action == "request.completed" and .method == "POST" and .path == "/v1/setup")] | length),
      completed_setup_audits: ([.[] | objects | select(.action == "setup.completed")] | length)
    }' "${FIXTURE_DIR}/engine.log" > "${QA_RUNTIME}/evidence/desktop-oidc-bootstrap.json" || status=1
    jq -e '.setup_requests == 1 and .completed_setup_audits == 1'       "${QA_RUNTIME}/evidence/desktop-oidc-bootstrap.json" >/dev/null || status=1
  fi
  rm -f "${FIXTURE_DIR}/idp.log" "${FIXTURE_DIR}/engine.log"
  rm -rf "${FIXTURE_DIR}/home" "${FIXTURE_DIR}/state"
  if [[ "$QA_PROVIDER_CLEANUP_VERIFIED" != true || "$QA_PROVIDER_REMAINING_RESOURCES" != 0 ]]; then status=1; fi
  exit "${status}"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

BOOTSTRAP_TOKEN="$(node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("hex"))')"
MASTER_KEY="$(node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("hex"))')"
DB_PASSWORD="$(node -e 'process.stdout.write(require("crypto").randomBytes(24).toString("base64url"))')"
export SUBKIT_DB_PORT="${QA_DB_PORT:-38132}"
export SUBKIT_DB_PASSWORD="${DB_PASSWORD}"
if [[ "$OBJECT_STORE_MODE" == prestarted-loopback ]]; then
  "${compose[@]}" up -d --wait --wait-timeout 180 postgres
else
  "${compose[@]}" up -d --wait --wait-timeout 180 postgres object-store
  "${compose[@]}" run --rm --no-deps object-store-init
  s3_secret=$(qa_compose_object_store_secret "${compose[@]}")
fi

object_env=(
  "OBJECT_STORAGE_ENDPOINT=http://127.0.0.1:${S3_PORT}"
  OBJECT_STORAGE_REGION=us-east-1 OBJECT_STORAGE_BUCKET=subkit
  "OBJECT_STORAGE_ACCESS_KEY_ID=${s3_access}"
  "OBJECT_STORAGE_SECRET_ACCESS_KEY=${s3_secret}"
  OBJECT_STORAGE_PATH_STYLE=true
)

QA_OIDC_HOST=127.0.0.1 QA_OIDC_EMAIL="${EMAIL}" QA_OIDC_CLIENT_ID=qa-desktop-fixture \
QA_OIDC_PORT="${IDP_PORT}" \
QA_OIDC_ISSUER="${IDP_ORIGIN}" \
QA_OIDC_ALLOWED_REDIRECT_ORIGIN="${ENGINE_ORIGIN}" \
node qa/desktop/oidc-server-fixture/oidc-provider.mjs >"${FIXTURE_DIR}/idp.log" 2>&1 &
IDP_PID=$!
for _ in $(seq 1 30); do
  curl --noproxy '*' --fail --silent "${IDP_ORIGIN}/health" >/dev/null && break
  sleep 1
done
curl --noproxy '*' --fail --silent --show-error "${IDP_ORIGIN}/health" >/dev/null

engine_events() {
  if [ -n "${ENGINE_PID:-}" ]; then
    cat "${FIXTURE_DIR}/engine.log"
  else
    docker logs "${ENGINE_CID}" 2>&1
  fi | python3 qa/evidence.py events >"${QA_RUNTIME}/evidence/desktop-oidc-engine.jsonl"
}

if [ "${QA_OIDC_ENGINE_MODE:-image}" = binary ]; then
  binary="${QA_RUNTIME}/engine_linux_x64"
  digest=$(jq -er '.asset_digests.engine_linux_x64 | select(test("^sha256:[a-f0-9]{64}$")) | sub("^sha256:";"")' "${QA_RUNTIME}/evidence/release.json")
  printf '%s  %s\n' "$digest" "$binary" | sha256sum --check
  mkdir -p "${FIXTURE_DIR}/home" "${FIXTURE_DIR}/state"
  env -i PATH="$PATH" HOME="${FIXTURE_DIR}/home" STATE_DIRECTORY="${FIXTURE_DIR}/state" \
    CONFIGURATION_DIRECTORY="${FIXTURE_DIR}/state" \
    NODE_ENV=production SUBKIT_ALLOW_MOCK=1 ENGINE_LISTEN_HOST=127.0.0.1 PORT="${ENGINE_PORT}" \
    DATABASE_URL="postgres://subkit:${DB_PASSWORD}@127.0.0.1:${SUBKIT_DB_PORT}/subkit" \
    MASTER_KEY="${MASTER_KEY}" SUBKIT_BOOTSTRAP_KEY="${BOOTSTRAP_TOKEN}" \
    "${object_env[@]}" "$binary" >"${FIXTURE_DIR}/engine.log" 2>&1 &
  ENGINE_PID=$!
else
  object_flags=()
  for setting in "${object_env[@]}"; do object_flags+=(-e "$setting"); done
  ENGINE_CID="$(docker run "${object_flags[@]}" -d --network host \
    --label "com.docker.compose.project=${PROJECT}" \
    -e HTTP_PROXY= -e HTTPS_PROXY= -e ALL_PROXY= -e http_proxy= -e https_proxy= -e all_proxy= \
    -e ENGINE_LISTEN_HOST=127.0.0.1 \
    -e PORT="${ENGINE_PORT}" \
    -e DATABASE_URL="postgres://subkit:${DB_PASSWORD}@127.0.0.1:${SUBKIT_DB_PORT}/subkit" \
    -e MASTER_KEY="${MASTER_KEY}" \
    -e NODE_ENV=production \
    -e SUBKIT_ALLOW_MOCK=1 \
    -e SUBKIT_BOOTSTRAP_KEY="${BOOTSTRAP_TOKEN}" \
    "${SUBKIT_IMAGE}")"
fi

for _ in $(seq 1 90); do
  curl --noproxy '*' --fail --silent "${ENGINE_ORIGIN}/ready" >/dev/null && break
  if { [ -n "${ENGINE_PID:-}" ] && ! kill -0 "${ENGINE_PID}" 2>/dev/null; } ||
     { [ -n "${ENGINE_CID:-}" ] && [ "$(docker inspect -f '{{.State.Running}}' "${ENGINE_CID}")" != true ]; }; then
    echo "Signed Engine exited before readiness." >&2
    engine_events
    exit 1
  fi
  sleep 1
done
curl --noproxy '*' --fail --silent --show-error "${ENGINE_ORIGIN}/ready" >/dev/null

# Replay the same public setup + signed CLI helper that the native fixture
# invokes. This Linux runtime is disposable and release-verified; it validates
# the helper without relying on macOS profile/keychain persistence.
QA_FIXTURE_ROOT="${FIXTURE_DIR}" \
QA_CLI="${cli}" \
QA_RUNTIME="${QA_RUNTIME}" \
QA_ENGINE_ORIGIN="${ENGINE_ORIGIN}" \
QA_OIDC_ISSUER="${IDP_ORIGIN}" \
QA_BOOTSTRAP_TOKEN="${BOOTSTRAP_TOKEN}" \
  bash qa/desktop/configure-runtime-oidc.sh
test -s "${QA_RUNTIME}/evidence/bundled-server-runtime-auth.json"
jq -e '.status=="verified" and .stage=="complete"' \
  "${QA_RUNTIME}/evidence/bundled-server-runtime-oidc-stage.json" >/dev/null
unset BOOTSTRAP_TOKEN


result=0
QA_ENGINE_ORIGIN="${ENGINE_ORIGIN}" \
QA_VERSION="${QA_VERSION}" QA_OIDC_ENGINE_MODE="${QA_OIDC_ENGINE_MODE:-image}" \
QA_OIDC_ISSUER_ORIGIN="${IDP_ORIGIN}" QA_OIDC_EVIDENCE="${FIXTURE_DIR}/evidence/browser-preflight.json" \
node qa/desktop/oidc-server-fixture/browser-preflight.mjs || result=$?

# Only sanitized structural evidence is made available to the caller.
if [ -f "${FIXTURE_DIR}/evidence/browser-preflight.json" ]; then
  cp "${FIXTURE_DIR}/evidence/browser-preflight.json" "${QA_RUNTIME}/evidence/desktop-oidc-browser-preflight.json"
fi
cp "${FIXTURE_DIR}/idp.log" "${QA_RUNTIME}/evidence/desktop-oidc-idp.jsonl"
engine_events
if [ "$result" -ne 0 ]; then exit "$result"; fi
echo "Prepared signed Engine + disposable OIDC fixture; native callback/session deliberately not exercised."
