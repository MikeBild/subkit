#!/usr/bin/env bash
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../../.." && pwd)
assets=$(realpath "${1:?supply the pinned release engine and signed manifest directory}")
out=$(realpath -m "${2:?supply an empty evidence directory}")
mkdir -p "$out"; test -z "$(ls -A "$out")"
runtime=$(mktemp -d)
name="subkit-supabase-${runtime##*.}"
name=${name,,}
engine_pid= service_pid=
cleanup(){
  test -z "$engine_pid" || { kill "$engine_pid" 2>/dev/null || true; wait "$engine_pid" 2>/dev/null || true; }
  test -z "$service_pid" || { kill "$service_pid" 2>/dev/null || true; wait "$service_pid" 2>/dev/null || true; }
  for c in "$name-rest" "$name-db" "$name-s3"; do
    if docker inspect "$c" >/dev/null 2>&1; then docker rm -fv "$c" >/dev/null; fi
  done
  if docker network inspect "$name" >/dev/null 2>&1; then docker network rm "$name" >/dev/null; fi
  docker ps -a -q --filter "label=qa.supabase=$name" >"$out/residual.txt"
  docker network ls -q --filter "label=qa.supabase=$name" >>"$out/residual.txt"
  docker volume ls -q --filter "label=qa.supabase=$name" >>"$out/residual.txt"
  for f in gateway.jsonl issuer.jsonl observations.json; do
    if [[ -f "$f" ]]; then cp "$f" "$out/"; fi
  done
  find "$runtime" -maxdepth 1 -name '*.png' -exec cp {} "$out/" \;
  if [[ -f "$runtime/engine.log" ]]; then python3 "$root/qa/evidence.py" events <"$runtime/engine.log" >"$out/runtime-events.jsonl"; fi
  rm -rf "$runtime"
  test ! -s "$out/residual.txt"
}
trap cleanup EXIT
cd "$runtime"
mkdir home config state docker
printf "{}\n" >docker/config.json
export DOCKER_CONFIG="$runtime/docker"
openssl pkeyutl -verify -pubin -inkey "${QA_RELEASE_PUBLIC_KEY:-$root/qa/release-public-key.pem}" -rawin -in "$assets/SHA256SUMS" -sigfile "$assets/SHA256SUMS.sig"
(cd "$assets" && awk '$2=="engine_linux_x64"' SHA256SUMS | sha256sum -c -)
cp "$assets"/SHA256SUMS{,.sig} "$out/"
chmod u+x "$assets/engine_linux_x64"
docker image inspect postgres:18.6-trixie postgrest/postgrest:v13.0.8 --format '{{.Id}} {{json .RepoDigests}}' >"$out/fixture-images.txt"
password=$(openssl rand -hex 20)
rest_password=$(openssl rand -hex 20)
export QA_REST_SECRET=$(openssl rand -hex 32) QA_PROJECT_KEY=$(openssl rand -hex 20)
export QA_BOOTSTRAP=$(openssl rand -hex 32)
read -r dbport QA_REST_PORT QA_ISSUER_PORT QA_GATEWAY_PORT engineport s3port < <(python3 - <<'PY'
import socket
s=[socket.socket() for _ in range(6)]
for x in s: x.bind(("127.0.0.1",0))
print(*(x.getsockname()[1] for x in s))
PY
)
export QA_REST_PORT QA_ISSUER_PORT QA_GATEWAY_PORT QA_BASE="http://127.0.0.1:$engineport"
docker network create --label "qa.supabase=$name" "$name" >/dev/null
docker run -d --name "$name-db" --label "qa.supabase=$name" --network "$name" --network-alias db -p "127.0.0.1:$dbport:5432" \
  -e POSTGRES_USER=qa -e POSTGRES_PASSWORD="$password" -e POSTGRES_DB=subkit postgres:18.6-trixie >/dev/null
for _ in $(seq 1 50); do docker exec "$name-db" pg_isready -h 127.0.0.1 -U qa -d subkit >/dev/null && break; sleep 1; done
docker exec "$name-db" psql -X -U qa -d subkit -v ON_ERROR_STOP=1 -c 'create database product_fixture'
docker exec -i "$name-db" psql -X -U qa -d product_fixture -v ON_ERROR_STOP=1 <"$here/backend.sql"
docker exec "$name-db" psql -X -U qa -d product_fixture -v ON_ERROR_STOP=1 \
  -c "create role authenticator login noinherit password '$rest_password'; grant product_client to authenticator" >/dev/null
docker run -d --name "$name-rest" --label "qa.supabase=$name" --network "$name" -p "127.0.0.1:$QA_REST_PORT:3000" \
  -e PGRST_DB_URI="postgres://authenticator:$rest_password@db/product_fixture" -e PGRST_DB_SCHEMAS=api \
  -e PGRST_JWT_SECRET="$QA_REST_SECRET" postgrest/postgrest:v13.0.8 >/dev/null
s3_image=chrislusf/seaweedfs@sha256:bb05d66d2963b1cc48073190781c3dd29e2c4c88a2ae2986bf58e38c86d89c6e
s3_secret=$(openssl rand -hex 20)
printf '{"identities":[{"name":"qa","credentials":[{"accessKey":"qa","secretKey":"%s"}],"actions":["Admin","Read","List","Tagging","Write"]}]}\n' "$s3_secret" >s3.json
chmod 644 s3.json
docker run -d --name "$name-s3" --label "qa.supabase=$name" --network "$name" -p "127.0.0.1:$s3port:9000" \
  -v "$runtime/s3.json:/etc/seaweedfs/s3.json:ro" "$s3_image" \
  server -dir=/data -master.volumePreallocate=false -s3 -s3.port=9000 -s3.config=/etc/seaweedfs/s3.json >/dev/null
for _ in $(seq 1 40); do
  docker exec "$name-s3" wget -Y off -q -O /dev/null http://127.0.0.1:8888/ && break
  sleep 1
done
printf 's3.bucket.create -name subkit\n' | docker exec -i "$name-s3" timeout 20 weed shell -master localhost:9333 -filer localhost:8888 >/dev/null
node "$here/services.mjs" >services.log 2>&1 & service_pid=$!
for _ in $(seq 1 25); do [[ -s session.json ]] && break; kill -0 "$service_pid"; sleep 1; done
env -i PATH="$PATH" TZ=UTC HOME="$runtime/home" CONFIGURATION_DIRECTORY="$runtime/config" STATE_DIRECTORY="$runtime/state" \
  NODE_ENV=production ENGINE_LISTEN_HOST=127.0.0.1 PORT="$engineport" DATABASE_URL="postgres://qa:$password@127.0.0.1:$dbport/subkit" \
  MASTER_KEY="$(openssl rand -hex 32)" SUBKIT_BOOTSTRAP_KEY="$QA_BOOTSTRAP" LLM_PROVIDER=mock SUBKIT_ALLOW_MOCK=1 \
  OBJECT_STORAGE_ENDPOINT="http://127.0.0.1:$s3port" OBJECT_STORAGE_REGION=us-east-1 OBJECT_STORAGE_BUCKET=subkit \
  OBJECT_STORAGE_ACCESS_KEY_ID=qa OBJECT_STORAGE_SECRET_ACCESS_KEY="$s3_secret" OBJECT_STORAGE_PATH_STYLE=true \
  "$assets/engine_linux_x64" >engine.log 2>&1 & engine_pid=$!
for _ in $(seq 1 60); do curl -fsS "$QA_BASE/ready" >/dev/null 2>&1 && break; kill -0 "$engine_pid"; sleep 1; done
curl -fsS "$QA_BASE/ready" >/dev/null
sha256sum "$assets/engine_linux_x64" | cut -d' ' -f1 >"$out/engine.sha256"
read_db(){
  docker exec "$name-db" psql -X -U qa -d product_fixture -At \
    -c "select coalesce(json_agg(delivery_preference order by owner_id),'[]') from api.delivery_preference"
}
read_db >"$out/before.json"
rc=0
node "$here/journey.mjs" || rc=$?
read_db >"$out/after.json"
if (( rc == 0 )); then
  python3 - "$out" <<'PYQA'
import json
import sys
from pathlib import Path

out = Path(sys.argv[1])
report = json.loads(Path("observations.json").read_text())
before = json.loads((out / "before.json").read_text())
after = json.loads((out / "after.json").read_text())
actual = {row["owner_id"]: row["method"] for row in after}
assert before == []
assert actual == dict(zip(report["subjects"], ("locker", "doorstep"), strict=True)), actual
events = [json.loads(line) for line in Path("gateway.jsonl").read_text().splitlines()]
rpc = [event for event in events if event["request"] and "caller_id" in event["request"]]
assert len(rpc) == 4
assert [event["request"]["caller_id"] for event in rpc] == report["subjects"] * 2
assert all(event["status"] == 200 for event in rpc)
PYQA
fi
exit "$rc"
