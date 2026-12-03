#!/usr/bin/env bash
# Run the production observer's actual read-only query against disposable PostgreSQL.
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
skip_unless '[[ "$(uname -s)" == Linux ]] && command -v docker >/dev/null' 'needs managed Linux with Docker for disposable PostgreSQL (runs in the hosted Linux cloud tasks)'
runtime=$(mktemp -d)
name="qa-workspace-readback-$(openssl rand -hex 6)"
started=false
cleanup() {
  if [[ "$started" == true ]]; then docker rm -fv "$name" >/dev/null 2>&1 || true; fi
  rm -rf "$runtime"
}
trap cleanup EXIT
openssl rand -hex 24 > "$runtime/db-password"
image=postgres:18.6-trixie@sha256:4ef4dbc939d61acea57712655ddb4b4ab27419c913f94cca0cd57cb3ea3c2280
docker run -d --name "$name" -p 127.0.0.1::5432 \
  -e POSTGRES_PASSWORD_FILE=/qa-secret -v "$runtime/db-password:/qa-secret:ro" "$image" >/dev/null
started=true
port=$(docker port "$name" 5432/tcp | cut -d: -f2)
for _ in $(seq 1 30); do
  docker exec "$name" pg_isready -U postgres -h 127.0.0.1 >/dev/null 2>&1 && break
  sleep 1
done
sql() { docker exec -i "$name" psql -qX -v ON_ERROR_STOP=1 -U postgres; }
sql <<'SQL'
CREATE SCHEMA subkit;
CREATE TABLE subkit.cockpit_installations (
  id uuid PRIMARY KEY, tenant_id uuid, owner_user_id uuid, kind text, revoked_at timestamptz
);
CREATE TABLE subkit.user_identities (tenant_id uuid, user_id uuid, subject text);
INSERT INTO subkit.cockpit_installations VALUES
  ('11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', 'desktop', NULL),
  ('44444444-4444-4444-8444-444444444444', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', 'desktop', now()),
  ('55555555-5555-4555-8555-555555555555', '22222222-2222-4222-8222-222222222222', '66666666-6666-4666-8666-666666666666', 'desktop', NULL);
INSERT INTO subkit.user_identities VALUES
  ('22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', 'qa-desktop-fixture-user'),
  ('22222222-2222-4222-8222-222222222222', '66666666-6666-4666-8666-666666666666', 'different-user');
SQL
python3 - "$runtime/db-password" "$port" <<'PY'
import ctypes.util
import runpy
import sys

query = runpy.run_path("qa/desktop/fixture-bound-workspace-readback.py")["query_installation"]
library = ctypes.util.find_library("pq")
assert library
context = {"postgres": {"libpq": library, "password_file": sys.argv[1], "port": int(sys.argv[2]),
                        "database": "postgres", "user": "postgres"}}
assert query(context, "11111111-1111-4111-8111-111111111111") == {
    "workspace": "22222222-2222-4222-8222-222222222222",
    "actor": "33333333-3333-4333-8333-333333333333",
}
assert query(context, "44444444-4444-4444-8444-444444444444") is None
assert query(context, "55555555-5555-4555-8555-555555555555") is None
assert query(context, "77777777-7777-4777-8777-777777777777") is None
print("Real PostgreSQL query: active expected actor accepted; revoked, wrong actor and missing row rejected.")
PY
