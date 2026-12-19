#!/usr/bin/env bash
# macOS-only fixture: run the unmodified, signed Desktop-bundled Engine as a
# separate server-mode process. This intentionally never touches the app's
# local-workspace folders, launcher secret, profile, or Electron child process.
set -euo pipefail
umask 077

: "${QA_RUNTIME:?job-scoped runtime is required}"
: "${QA_VERSION:?signed release version is required}"
: "${QA_DESKTOP_RELEASE_VERIFIED:?the existing signed-DMG resolver must set this guard}"
: "${QA_DESKTOP_OBJECT_STORE:=seaweedfs}"
: "${QA_CLI:?signed release CLI path is required for runtime configuration}"

[[ "$(uname -s)" == Darwin && "$(uname -m)" == arm64 ]] || {
  echo "Bundled server fixture only supports hosted Apple Silicon macOS." >&2; exit 2;
}
[[ "${QA_DESKTOP_RELEASE_VERIFIED}" == "true" ]] || {
  echo "The release verifier guard was not asserted." >&2; exit 2;
}
runtime="$(cd "${QA_RUNTIME}" && pwd -P)"
app="${QA_DESKTOP_APP:-}"
if [[ -z "${app}" ]]; then
  candidates=("${runtime}"/*.app)
  [[ ${#candidates[@]} == 1 ]] || { echo "Set QA_DESKTOP_APP to the single verified bundle." >&2; exit 2; }
  app="${candidates[0]}"
fi
app="$(cd "${app}" && pwd -P)"
case "${app}" in "${runtime}"/*) ;; *) echo "The verified app must be below QA_RUNTIME." >&2; exit 2;; esac
[[ -d "${app}/Contents/Resources/local" ]] || { echo "Bundle has no local runtime resources." >&2; exit 2; }
/usr/bin/codesign --verify --deep --strict "${app}"
actual_version="$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "${app}/Contents/Info.plist")"
[[ "${actual_version}" == "${QA_VERSION#v}" ]] || {
  echo "Bundle version ${actual_version} differs from requested ${QA_VERSION}." >&2; exit 2;
}

engine="${app}/Contents/Resources/local/engine"
postgres_dir="${app}/Contents/Resources/local/postgres"
for program in "${engine}" "${postgres_dir}/bin/initdb" "${postgres_dir}/bin/postgres" "${postgres_dir}/bin/pg_isready"; do
  [[ -x "${program}" ]] || { echo "Required signed bundle program missing: ${program##*/}" >&2; exit 2; }
done
if [[ "${QA_DESKTOP_OBJECT_STORE}" == seaweedfs ]]; then
  : "${QA_S3_BINARY:?prepare-seaweedfs.py must provide the verified weed binary}"
  s3="$(cd "${QA_S3_BINARY%/*}" && pwd -P)/${QA_S3_BINARY##*/}"
  [[ -x "${s3}" && "${s3##*/}" == weed ]] || {
    echo "QA_S3_BINARY must be the verified SeaweedFS weed binary." >&2; exit 2;
  }
elif [[ "${QA_DESKTOP_OBJECT_STORE}" != rustfs ]]; then
  echo "QA_DESKTOP_OBJECT_STORE must be seaweedfs or rustfs." >&2
  exit 2
fi

root="${runtime}/bundled-server-oidc"
mkdir "$root" 2>/dev/null || { echo "Refuse to reuse a fixture root." >&2; exit 2; }
mkdir -p "${root}/"{pgdata,s3,config,evidence,logs}
chmod 700 "${root}" "${root}/"{pgdata,s3,config,evidence,logs}

# Allocate all loopback ports in one process so this fixture cannot use a
# fixed service port or duplicate a port internally.
read -r engine_port pg_port s3_port master_port master_grpc_port volume_port volume_grpc_port filer_port filer_grpc_port s3_grpc_port idp_port < <(
  python3 - <<'PY'
import socket
sockets = []
try:
    for _ in range(11):
        s = socket.socket()
        s.bind(("127.0.0.1", 0))
        sockets.append(s)
    print(" ".join(str(s.getsockname()[1]) for s in sockets))
finally:
    for s in sockets:
        s.close()
PY
)
[[ -n "${idp_port:-}" ]] || { echo "could not allocate fixture ports" >&2; exit 2; }
engine_origin="http://localhost:${engine_port}"
idp_origin="http://127.0.0.1:${idp_port}"
s3_origin="http://127.0.0.1:${s3_port}"
db_password="$(node -e 'process.stdout.write(require("crypto").randomBytes(24).toString("base64url"))')"
master_key="$(node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("hex"))')"
bootstrap_token="$(node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("hex"))')"
s3_access="qa-bundled-server"
s3_secret="$(node -e 'process.stdout.write(require("crypto").randomBytes(24).toString("base64url"))')"

phase=postgres
cleanup() {
  status=$?
  trap - EXIT INT TERM
  if (( status != 0 && status != 130 && status != 143 )); then
    printf '{"phase":"%s","exit":%s}\n' "$phase" "$status" > "$runtime/evidence/bundled-server-fixture-failure.json"
  fi
  [[ -n "${engine_pid:-}" ]] && kill "${engine_pid}" >/dev/null 2>&1 || true
  [[ -n "${s3_pid:-}" ]] && kill "${s3_pid}" >/dev/null 2>&1 || true
  [[ -n "${seaweedfs_socket_dir:-}" ]] && rm -rf "${seaweedfs_socket_dir}" || true
  [[ -n "${idp_pid:-}" ]] && kill "${idp_pid}" >/dev/null 2>&1 || true
  [[ -f "${root}/pgdata/postmaster.pid" ]] && "${postgres_dir}/bin/pg_ctl" -D "${root}/pgdata" stop -m fast -w -t 20 >/dev/null 2>&1 || true
  rm -f "$root/idp-origin" "$root/db-password" "$root/fixture-readback-context.json" "$root/engine-control"*
  rm -rf "${root}/pgdata" "${root}/s3" "${root}/rustfs" "${root}/config" "${root}/logs" "${root}/cli-home"
  exit "${status}"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

printf '%s' "${db_password}" | "${postgres_dir}/bin/initdb" -D "${root}/pgdata" -U subkit --pwfile=/dev/stdin -A scram-sha-256 -E UTF8 --locale=C --no-instructions >/dev/null
"${postgres_dir}/bin/postgres" -D "${root}/pgdata" -h 127.0.0.1 -p "${pg_port}" >"${root}/logs/postgres.log" 2>&1 &
pg_pid=$!
for _ in $(seq 1 60); do
  kill -0 "$pg_pid" 2>/dev/null || exit 1
  "${postgres_dir}/bin/pg_isready" -h 127.0.0.1 -p "${pg_port}" -U subkit -d postgres >/dev/null 2>&1 && break
  sleep 1
done
"${postgres_dir}/bin/pg_isready" -h 127.0.0.1 -p "${pg_port}" -U subkit -d postgres >/dev/null

phase=object_storage
start_rustfs_fallback() {
  # This alternative is deliberately narrow: it supplies only the Engine's
  # disposable auth fixture and cannot certify SubKit object-storage behavior.
  source qa/desktop/oidc-object-store/probe.sh
  source qa/desktop/oidc-object-store/rustfs.sh
  export QA_OIDC_S3_PORT="${s3_port}"
  export QA_OIDC_S3_ACCESS="${s3_access}"
  export QA_OIDC_S3_SECRET="${s3_secret}"
  prepare_rustfs "${root}/rustfs/archive"
  cp "${root}/rustfs/archive/provenance.json" "${runtime}/evidence/rustfs-provenance.json"
  start_rustfs "${root}/rustfs"
  s3_pid="${RUSTFS_PID}"
  local listeners
  listeners="$(lsof -nP -a -p "${s3_pid}" -iTCP -sTCP:LISTEN 2>/dev/null | awk 'NR>1 { print $9 }' || true)"
  [[ "${listeners}" == "127.0.0.1:${s3_port}" ]] || {
    echo "RustFS did not expose exactly one loopback listener." >&2; return 1;
  }
  s3_roundtrip "${root}/rustfs" "${runtime}/evidence/rustfs-sigv4-roundtrip.json"
}

record_object_store_selection() {
  local selected=$1 reason=$2 status=$3
  local event
  event="$(printf '{"selected":"%s","reason":"%s","status":"%s","scope":"desktop_authentication_fixture_only"}' \
    "$selected" "$reason" "$status")"
  printf '%s\n' "$event" > "$runtime/evidence/object-store-selection.json"
  printf '%s\n' "$event" >> "$runtime/evidence/object-store-selection-events.jsonl"
}
cleanup_primary() {
  if [[ -n "${s3_pid:-}" ]]; then
    kill "${s3_pid}" >/dev/null 2>&1 || true
    wait "${s3_pid}" >/dev/null 2>&1 || true
    s3_pid=
  fi
  remove_bundled_seaweedfs_sockets
}
start_primary() {
  source qa/desktop/bundled-seaweedfs.sh
  start_bundled_seaweedfs
}
start_fallback() {
  start_rustfs_fallback
}

case "${QA_DESKTOP_OBJECT_STORE}" in
  seaweedfs)
    # Seaweed is preferred. Fallback is reached only after its actual child
    # readiness or signed S3 roundtrip fails, never merely after preparation.
    source qa/desktop/object-store-failover.sh
    run_object_store_failover
    storage_provider="${QA_DESKTOP_OBJECT_STORE_RESOLVED}"
    ;;
  rustfs)
    # An explicit RustFS run is retained for isolated fault diagnosis.
    if start_rustfs_fallback; then
      storage_provider=rustfs
      QA_DESKTOP_OBJECT_STORE_RESOLVED=rustfs
      export QA_DESKTOP_OBJECT_STORE_RESOLVED
      record_object_store_selection rustfs explicit passed
    else
      rustfs_exit=$?
      record_object_store_selection rustfs rustfs_start_or_signed_roundtrip_failed failed
      exit "${rustfs_exit}"
    fi
    ;;
esac
export QA_DESKTOP_OBJECT_STORE_RESOLVED="${storage_provider}"

# Production Engine ignores a local config file. Only bootstrap-only process
# bindings are passed below; OIDC is written through the signed CLI after setup.
phase=identity_provider
QA_OIDC_PORT="${idp_port}" QA_OIDC_ISSUER="${idp_origin}" \
QA_OIDC_ALLOWED_REDIRECT_ORIGIN="${engine_origin}" \
  node qa/desktop/oidc-server-fixture/oidc-provider.mjs >"${root}/logs/idp.log" 2>&1 &
idp_pid=$!
for _ in $(seq 1 30); do
  kill -0 "$idp_pid" 2>/dev/null || exit 1
  curl --fail --silent --show-error "${idp_origin}/health" >/dev/null 2>&1 && break
  sleep 1
done
curl --fail --silent --show-error "${idp_origin}/health" >/dev/null

phase=engine
# NODE_ENV=production as shipped (development would seed a dev tenant, run 45543642051:
# setup answered 410 gone). The Engine origin is http://localhost (see engine_origin): the
# browser keeps the Engine's Secure session cookies on localhost, not on a bare 127.0.0.1,
# where run 45311391094 lost the session after the OIDC callback.
fixture_node_env="${QA_FIXTURE_ENGINE_NODE_ENV:-production}"
export QA_FIXTURE_ENGINE_NODE_ENV="$fixture_node_env"
# bug #1581: the Engine runs under fixture-engine-supervisor.sh, so `engine-control` can stop it
# and start it again with the same origin, data and secrets. The log is appended to, so offsets
# taken before an outage stay valid.
source qa/desktop/fixture-engine-supervisor.sh
launch_engine() {
NODE_ENV="$fixture_node_env" \
SUBKIT_ALLOW_MOCK=1 \
ENGINE_LISTEN_HOST=127.0.0.1 \
MASTER_KEY="${master_key}" \
DATABASE_URL="postgres://subkit:${db_password}@127.0.0.1:${pg_port}/postgres" \
PORT="${engine_port}" \
OBJECT_STORAGE_BACKEND=s3 \
OBJECT_STORAGE_ENDPOINT="${s3_origin}" \
OBJECT_STORAGE_REGION=us-east-1 \
OBJECT_STORAGE_BUCKET=subkit \
OBJECT_STORAGE_ACCESS_KEY_ID="${s3_access}" \
OBJECT_STORAGE_SECRET_ACCESS_KEY="${s3_secret}" \
OBJECT_STORAGE_PATH_STYLE=true \
SUBKIT_DEPLOYMENT_MODE=server \
SUBKIT_BOOTSTRAP_KEY="${bootstrap_token}" \
"${engine}" >>"${root}/logs/engine.log" 2>&1 &
engine_pid=$!
}
launch_engine
wait_engine_ready 120 || exit 1
printf "%s\n" "${engine_origin}" > "${root}/engine-origin"
chmod 600 "${root}/engine-origin"
printf '%s\n' "$idp_origin" > "$root/idp-origin"
chmod 600 "$root/idp-origin"

# Bootstrap and configure dynamic OIDC exclusively through the signed release CLI.
# Its HOME is job-scoped and removed by cleanup; no API key or provider value is
# written to uploaded evidence.
phase=runtime_oidc
QA_ENGINE_ORIGIN="${engine_origin}" \
QA_OIDC_ISSUER="${idp_origin}" \
QA_BOOTSTRAP_TOKEN="${bootstrap_token}" \
QA_FIXTURE_ROOT="${root}" \
QA_READBACK_KEY_FILE="${root}/config/readback-key" \
  bash qa/desktop/configure-runtime-oidc.sh
# bug #1581: QA_SIGNIN_ENGINE_CONTROL for the offline capture journey; written before the ready marker.
write_engine_control "${root}/engine-control"
printf '%s\n' "$db_password" > "$root/db-password"
chmod 600 "$root/db-password"
jq -n --arg libpq "$postgres_dir/lib/libpq.5.dylib" --arg password_file "$root/db-password" --argjson port "$pg_port" '
  {schema_version:1,actor_subject:"qa-desktop-fixture-user",engine_log:"logs/engine.log",
   postgres:{libpq:$libpq,password_file:$password_file,port:$port,database:"postgres",user:"subkit"}}' \
  > "$root/fixture-readback-context.json"
chmod 600 "$root/fixture-readback-context.json"
node - "${root}/evidence/bundled-server-fixture.json" "${app}" "${engine}" <<'NODE'
const { createHash } = require("crypto");
const { readFileSync, writeFileSync } = require("fs");
const [out, app, engine] = process.argv.slice(2);
const sha256 = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");
writeFileSync(out, JSON.stringify({
  suite: "signed_bundled_engine_server_fixture",
  status: "runtime_oidc_configured",
  bundle_path_scoped: true,
  engine_sha256: sha256(engine),
  loopback_only: true,
  object_store: process.env.QA_DESKTOP_OBJECT_STORE_RESOLVED || "seaweedfs",
  object_store_scope: "Desktop authentication fixture only; not S3 product certification.",
  // Exact origins are intentionally retained only in the process environment.
  deployment_mode: "server",
  engine_node_env: process.env.QA_FIXTURE_ENGINE_NODE_ENV,
  engine_origin_host: "localhost (Secure cookies are kept on localhost over http)",
  normal_user_paths: {
    browser_oidc: "runtime configuration read back; ready for the visible generic OIDC authorization-code flow",
    desktop_pkce: "runtime configuration read back; signed Desktop callback and session exchange remain unexecuted"
  },
  limitations: ["No native Desktop profile, callback, cookie or Desktop code has been created."],
}, null, 2) + "\n", { mode: 0o600 });
NODE
mv "${root}/evidence/bundled-server-fixture.json" "${runtime}/evidence/bundled-server-fixture.json"
printf '%s\n' "Prepared isolated server fixture for visible Desktop confirmation."
phase=running
# Deliberate hand-off: the caller can now drive Desktop UI and then invoke
# normal-server-signin-fixture.sh before this process exits. Until then the supervisor serves
# engine-control requests; an Engine that ends on its own still ends the fixture.
supervise_engine
