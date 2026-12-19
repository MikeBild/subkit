#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
# Outside CI a missing platform prerequisite is an explicit, visible skip; in CI it fails.
skip_unless() {
  if eval "$1"; then return 0; fi
  if [[ "${GITHUB_ACTIONS:-}" == true || "${QA_REQUIRE_PLATFORM_TESTS:-}" == 1 ]]; then
    echo "Required test prerequisite missing: $2" >&2; exit 1
  fi
  echo "SKIP $(basename "$0"): $2"; exit 0
}
seaweed_arg=${1:-}
skip_unless '[[ "$(uname -s)-$(uname -m)" == Linux-x86_64 && -n "$seaweed_arg" ]]' 'needs Linux amd64 and the verified SeaweedFS 4.55 binary as argument'
s3=$(realpath "${1:?Pass the verified SeaweedFS 4.55 Linux amd64 binary}")
[[ "$(uname -s)-$(uname -m)" == Linux-x86_64 ]]
"$s3" version | grep -E ' 4\.55 .* linux amd64'
base=$(mktemp -d)
# bug #1578: run at the depth of the hosted macOS runner's desktop-nightly fixture root, so a
# socket folder below the root no longer fits the Unix socket path limit.
root="$base/Users/runner/work/subkit/subkit/.journeys/run/desktop-nightly/bundled-server-oidc"
cleanup() {
  status=$?
  if [[ -n "${s3_pid:-}" ]]; then
    kill "$s3_pid" 2>/dev/null || true
    wait "$s3_pid" 2>/dev/null || true
  fi
  remove_bundled_seaweedfs_sockets 2>/dev/null || true
  rm -rf "$base"
  exit "$status"
}
trap cleanup EXIT
mkdir -p "$root"/{s3,config,logs}
read -r s3_port master_port master_grpc_port volume_port volume_grpc_port filer_port filer_grpc_port s3_grpc_port < <(python3 - <<'PY'
import socket
sockets = [socket.socket() for _ in range(8)]
for sock in sockets:
    sock.bind(("127.0.0.1", 0))
print(*(sock.getsockname()[1] for sock in sockets))
PY
)
s3_origin="http://127.0.0.1:$s3_port"
s3_access=$(openssl rand -hex 12)
s3_secret=$(openssl rand -hex 24)
source qa/desktop/bundled-seaweedfs.sh
start_bundled_seaweedfs
actual=$(lsof -nP -a -p "$s3_pid" -iTCP -sTCP:LISTEN 2>/dev/null | awk 'NR>1 { print $9 }' | sort -u)
expected=$(printf '127.0.0.1:%s\n' "$s3_port" "$master_port" "$master_grpc_port" "$volume_port" "$volume_grpc_port" "$filer_port" "$filer_grpc_port" "$s3_grpc_port" | sort -u)
printf '%s\n' "$actual"
[[ "$actual" == "$expected" ]]
printf '%s\n' 'Shared SeaweedFS service readiness, bucket creation, and signed HTTP roundtrip passed'
