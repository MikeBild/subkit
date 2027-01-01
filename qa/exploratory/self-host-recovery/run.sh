#!/usr/bin/env bash
set -Eeuo pipefail
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/release-pin.sh"
umask 077
cd "$(git rev-parse --show-toplevel)"
repo=$PWD
journey="$repo/qa/exploratory/self-host-recovery/journey.mjs"
linked=${QA_BACKUP_LINKED_OUTPUT:-0}
if [[ "$linked" == 1 ]]; then
  test "$(uname -s)" = Linux && test "${GITHUB_ACTIONS:-}" != true
  test -z "${QA_BACKUP_ROOT:-}${QA_BACKUP_SOURCE_PROJECT:-}${QA_BACKUP_TARGET_PROJECT:-}"
  test "${QA_BACKUP_KEEP:-0}${QA_BACKUP_SEEDED:-0}${QA_BACKUP_CHECKPOINT:-0}" = 000
  : "${QA_BACKUP_EVIDENCE:?Supply a new empty evidence directory}"
  QA_BACKUP_EVIDENCE=$(realpath -m "$QA_BACKUP_EVIDENCE")
  mkdir -p "$QA_BACKUP_EVIDENCE"
  test -z "$(ls -A "$QA_BACKUP_EVIDENCE")"
  journey="$repo/qa/exploratory/self-host-recovery/linked-output.mjs"
fi
runtime=${QA_BACKUP_ROOT:-$(mktemp -d /tmp/subkit-recovery-XXXXXXXX)}
runtime=$(realpath "$runtime")
mkdir -p "$runtime"/{source,target,backup,evidence}
suffix=$(printf '%s' "$runtime" | sha256sum | cut -c1-10)
src_project=${QA_BACKUP_SOURCE_PROJECT:-subkit-backup-src-$suffix}
dst_project=${QA_BACKUP_TARGET_PROJECT:-subkit-backup-dst-$suffix}
[[ "$src_project" == subkit-backup-src-* && "$dst_project" == subkit-backup-dst-* ]]
export QA_RUNTIME="$runtime"
export NO_PROXY="localhost,127.0.0.1,${NO_PROXY:-}"
export no_proxy="$NO_PROXY"
image=mikebild/subkit@sha256:59fff1b25c66285165705e20b42e85fdb4d8d8d98bf9f3412e6e778fdb92e8ec
tar_image=oven/bun:1.4.5-debian@sha256:3dddea58e1f8f2240eca906b023fedb944f9a8352515a35309fd0c879fe00aaa

src() { (cd "$runtime/source" && docker compose -p "$src_project" "$@"); }
dst() { (cd "$runtime/target" && docker compose -p "$dst_project" "$@"); }
remaining() {
  local project=$1
  printf '%s containers=%s volumes=%s networks=%s\n' "$project" \
    "$(docker ps -aq --filter "label=com.docker.compose.project=$project" | wc -l)" \
    "$(docker volume ls -q --filter "label=com.docker.compose.project=$project" | wc -l)" \
    "$(docker network ls -q --filter "label=com.docker.compose.project=$project" | wc -l)"
}
volume_for() {
  local container
  container=$("$1" ps -aq object-store)
  docker inspect --format '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}' "$container"
}
source_relay_pid=
relay_pid=
clean() {
  local outcome=$?
  trap - EXIT
  for pid in "$relay_pid" "$source_relay_pid"; do
    if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
  done
  if [[ ${QA_BACKUP_KEEP:-0} != 1 ]]; then
    if [[ -f "$runtime/source/docker-compose.yml" ]]; then src down --volumes --remove-orphans >/dev/null 2>&1 || outcome=1; fi
    if [[ -f "$runtime/target/docker-compose.yml" ]]; then dst down --volumes --remove-orphans >/dev/null 2>&1 || outcome=1; fi
    { remaining "$src_project"; remaining "$dst_project"; } > "$runtime/evidence/cleanup.txt"
    rm -f -- "$runtime"/{fixture.json,backup-pass,handoff-v1.txt,handoff-v2.txt,handoff-v3.txt} "$runtime"/{source,target}/.env
    rm -f -- "$runtime"/backup/{postgres.dump.enc,objects.tar.enc,env.enc,docker-compose.yml,SHA256SUMS}
    rm -rf -- "$runtime"/profile-{seed,after-backup,target,source-final}
  fi
  if [[ "$linked" == 1 ]]; then
    date -u +%FT%TZ >"$runtime/evidence/end.txt"
    printf '%s\n' "$outcome" >"$runtime/evidence/exit-code.txt"
    if [[ -n "${QA_BACKUP_EVIDENCE:-}" ]]; then cp -a "$runtime/evidence/." "$QA_BACKUP_EVIDENCE/"; fi
    rm -rf -- "$runtime"
  fi
  exit "$outcome"
}
if [[ -n "$(docker ps -aq --filter "label=com.docker.compose.project=$dst_project")$(docker volume ls -q --filter "label=com.docker.compose.project=$dst_project")$(docker network ls -q --filter "label=com.docker.compose.project=$dst_project")" ]]; then
  echo 'Choose an unused target Compose project' >&2
  exit 2
fi
if [[ ${QA_BACKUP_SEEDED:-0} != 1 && -n "$(docker ps -aq --filter "label=com.docker.compose.project=$src_project")$(docker volume ls -q --filter "label=com.docker.compose.project=$src_project")$(docker network ls -q --filter "label=com.docker.compose.project=$src_project")" ]]; then
  echo 'Choose an unused source Compose project' >&2
  exit 2
fi
trap clean EXIT
if [[ "$linked" == 1 ]]; then
  date -u +%FT%TZ >"$runtime/evidence/start.txt"
  git rev-parse HEAD >"$runtime/evidence/qa-commit.txt"
  df -Pk "$runtime" | awk 'NR==2 {print $4}' >"$runtime/evidence/free-kib-start.txt"
  gh release download "$QA_PIN_TAG" -R MikeBild/subkit -D "$runtime" -p SHA256SUMS -p SHA256SUMS.sig
  openssl pkeyutl -verify -pubin -inkey "${QA_RELEASE_PUBLIC_KEY:-$repo/qa/release-public-key.pem}" -rawin \
    -in "$runtime/SHA256SUMS" -sigfile "$runtime/SHA256SUMS.sig" >"$runtime/evidence/signature.txt"
  cp "$runtime/SHA256SUMS" "$runtime/SHA256SUMS.sig" "$runtime/evidence/"
fi
if [[ ! -f "$runtime/docker-compose.yml" || ! -f "$runtime/subkit-linux-x64" ]]; then
  gh release download "$QA_PIN_TAG" -R MikeBild/subkit -D "$runtime" -p docker-compose.yml -p subkit-linux-x64 --skip-existing
fi
(
  cd "$runtime"
  printf '%s\n' \
    '87f2cd75573b76670884680477af9e39f0a227d80da56b9a8533ffbfe23117ff  docker-compose.yml' \
    '50aff027c18257e1eacf7921224c195aad38980848c43c2b2b4d0d8eafe1489c  subkit-linux-x64' | sha256sum -c -
  chmod u+x subkit-linux-x64
  ./subkit-linux-x64 --version
) > "$runtime/evidence/assets.txt"
if [[ "$linked" != 1 || -z "${QA_PLAYWRIGHT_MODULE:-}" ]]; then
  npm_config_cache="$runtime/npm-cache" npm ci --prefix qa --no-audit --no-fund >/dev/null
fi
if [[ "$linked" == 1 ]]; then
  (cd "$runtime" && grep -E '  (docker-compose.yml|subkit-linux-x64)$' SHA256SUMS | sha256sum -c -) >>"$runtime/evidence/signature.txt"
fi

read -r src_port src_db dst_port dst_db < <(python3 -c 'import socket; sockets=[socket.socket() for _ in range(4)]; [s.bind(("127.0.0.1",0)) for s in sockets]; print(*(s.getsockname()[1] for s in sockets))')
if [[ ${QA_BACKUP_SEEDED:-0} == 1 ]]; then
  jq -e '.result=="passed"' "$runtime/evidence/seed.json" >/dev/null
  src_port=$(sed -n 's/^SUBKIT_HOST_PORT=//p' "$runtime/source/.env")
else
  cp "$runtime/docker-compose.yml" "$runtime/source/"
  cp "$repo/qa/exploratory/clipper/compose.cloud.yml" "$runtime/source/docker-compose.override.yml"
  if [[ "$linked" == 1 ]]; then
    printf '\nnetworks:\n  default:\n    internal: true\n' >> "$runtime/source/docker-compose.override.yml"
  fi
  {
    printf 'SUBKIT_IMAGE=%s\nSUBKIT_HOST_PORT=%s\nSUBKIT_DB_PORT=%s\nBIND_ADDRESS=127.0.0.1\n' "$image" "$src_port" "$src_db"
    for key in MASTER_KEY SUBKIT_DB_PASSWORD SUBKIT_BOOTSTRAP_KEY; do printf '%s=%s\n' "$key" "$(openssl rand -hex 32)"; done
  } > "$runtime/source/.env"
  SUBKIT_ALLOW_MOCK=1 src up -d --wait --wait-timeout 360 > "$runtime/source-start.log" 2>&1
  if [[ "$linked" == 1 ]]; then
    docker network inspect --format '{{.Internal}}' "$(docker network ls -q --filter "label=com.docker.compose.project=$src_project")" |
      grep -x true >"$runtime/evidence/source-network-internal.txt"
    if ! curl --max-time 3 -fsS "http://127.0.0.1:$src_port/ready" >/dev/null 2>&1; then
      node "$repo/qa/exploratory/self-host-recovery/loopback-relay.mjs" "$(src ps -q engine)" "$src_port" >"$runtime/source-relay.log" 2>&1 &
      source_relay_pid=$!
      for i in $(seq 1 10); do
        if curl --max-time 3 -fsS "http://127.0.0.1:$src_port/ready" >/dev/null 2>&1; then break; fi
        sleep 1
      done
    fi
  fi
  QA_BASE="http://127.0.0.1:$src_port" SUBKIT_BOOTSTRAP_KEY="$(sed -n 's/^SUBKIT_BOOTSTRAP_KEY=//p' "$runtime/source/.env")" node "$journey" seed
fi
docker pull "$tar_image" > "$runtime/tar-pull.log" 2>&1
seal() { openssl enc -aes-256-cbc -pbkdf2 -salt -pass "file:$runtime/backup-pass" "$@"; }
unseal() { seal -d -in "$1"; }
if [[ ${QA_BACKUP_CHECKPOINT:-0} == 1 ]]; then
  (cd "$runtime/backup" && sha256sum -c SHA256SUMS) >/dev/null
  src_volume=$(volume_for src)
else
openssl rand -hex 32 > "$runtime/backup-pass"

source_engine=$(src ps -q engine)
docker inspect --format '{{.Config.Image}} {{.Image}}' "$source_engine" > "$runtime/evidence/source-image.txt"
docker exec "$source_engine" sha256sum /usr/local/bin/engine.bin >> "$runtime/evidence/source-image.txt"
cp "$runtime/source/docker-compose.yml" "$runtime/backup/docker-compose.yml"
seal -in "$runtime/source/.env" -out "$runtime/backup/env.enc"
src stop engine > "$runtime/backup.log" 2>&1
src exec -T postgres pg_dump -U subkit -d subkit -Fc | seal -out "$runtime/backup/postgres.dump.enc"
src stop object-store >> "$runtime/backup.log" 2>&1
src_volume=$(volume_for src)
test -n "$src_volume"
docker run --rm --network none -v "$src_volume:/data:ro" --entrypoint tar "$tar_image" -C /data -cf - . | seal -out "$runtime/backup/objects.tar.enc"
(
  cd "$runtime/backup"
  chmod 0600 docker-compose.yml env.enc postgres.dump.enc objects.tar.enc
  sha256sum docker-compose.yml env.enc postgres.dump.enc objects.tar.enc > SHA256SUMS
  sha256sum -c SHA256SUMS
  cp SHA256SUMS "$runtime/evidence/backup-sha256.txt"
  wc -c postgres.dump.enc objects.tar.enc
) > "$runtime/evidence/backup-checks.txt"
# Validate the PostgreSQL stream before making the source writable again.
unseal "$runtime/backup/postgres.dump.enc" | src exec -T postgres pg_restore --list >/dev/null
if [[ "$linked" == 1 ]]; then
  sed -n '2p' "$runtime/evidence/source-image.txt" | awk '{print $1}' >"$runtime/evidence/engine-binary-sha256.txt"
  test "$(cat "$runtime/evidence/engine-binary-sha256.txt")" = "$(awk '$2=="engine_linux_x64"{print $1}' "$runtime/SHA256SUMS")"
  mkdir "$runtime/incomplete"
  for f in SHA256SUMS docker-compose.yml env.enc postgres.dump.enc; do ln "$runtime/backup/$f" "$runtime/incomplete/$f"; done
  if (cd "$runtime/incomplete" && sha256sum -c SHA256SUMS) > /dev/null 2>&1; then
    echo 'Missing archive was unexpectedly accepted' >&2
    exit 1
  fi
  rm -rf "$runtime/incomplete"
  printf 'missing_object_archive_rejected_by_checksum=true\n' >"$runtime/evidence/incomplete-check.txt"
fi
SUBKIT_ALLOW_MOCK=1 src up -d --wait --wait-timeout 200 > "$runtime/source-restart.log" 2>&1
fi
QA_BASE="http://127.0.0.1:$src_port" node "$journey" after-backup

cp "$runtime/backup/docker-compose.yml" "$runtime/target/"
cp "$repo/qa/exploratory/clipper/compose.cloud.yml" "$runtime/target/docker-compose.override.yml"
printf '\nnetworks:\n  default:\n    internal: true\n' >> "$runtime/target/docker-compose.override.yml"
unseal "$runtime/backup/env.enc" | sed -e "s/^SUBKIT_HOST_PORT=.*/SUBKIT_HOST_PORT=$dst_port/" -e "s/^SUBKIT_DB_PORT=.*/SUBKIT_DB_PORT=$dst_db/" > "$runtime/target/.env"
dst create postgres object-store > "$runtime/restore.log" 2>&1
dst_volume=$(volume_for dst)
test -n "$dst_volume"
test "$src_volume" != "$dst_volume"
printf 'different_object_volumes=true\n' > "$runtime/evidence/restore-checks.txt"
unseal "$runtime/backup/objects.tar.enc" | docker run --rm -i --network none -v "$dst_volume:/data" --entrypoint tar "$tar_image" -C /data -xf -
dst up -d --wait postgres >> "$runtime/restore.log" 2>&1
unseal "$runtime/backup/postgres.dump.enc" | dst exec -T postgres pg_restore --exit-on-error --clean --if-exists --no-owner -U subkit -d subkit >> "$runtime/restore.log" 2>&1
printf 'pg_restore_exit=0\n' >> "$runtime/evidence/restore-checks.txt"

if [[ "$linked" != 1 ]]; then
# Exercise the documented prerequisite against the restored copy only.
SUBKIT_ALLOW_MOCK=1 MASTER_KEY= dst up -d --no-deps engine >> "$runtime/restore.log" 2>&1
for i in $(seq 1 20); do
  if dst logs --no-color --no-log-prefix engine 2>/dev/null | grep -F 'MASTER_KEY or MASTER_KEY_FILE is required' > "$runtime/evidence/missing-key.txt"; then break; fi
  sleep 1
done
test -s "$runtime/evidence/missing-key.txt"
if curl -fsS "http://127.0.0.1:$dst_port/ready" > /dev/null 2>&1; then
  echo 'Target unexpectedly ready without MASTER_KEY' >&2
  exit 3
fi
printf 'target_ready_without_key=false\n' >> "$runtime/evidence/missing-key.txt"
QA_BASE="http://127.0.0.1:$src_port" node "$journey" source-final
cp "$runtime/evidence/source-final.json" "$runtime/evidence/source-after-key-failure.json"

fi

SUBKIT_ALLOW_MOCK=1 dst up -d --wait --wait-timeout 240 >> "$runtime/restore.log" 2>&1
target_engine=$(dst ps -q engine)
docker inspect --format '{{.Config.Image}} {{.Image}}' "$target_engine" > "$runtime/evidence/target-image.txt"
docker exec "$target_engine" sha256sum /usr/local/bin/engine.bin >> "$runtime/evidence/target-image.txt"
cmp "$runtime/evidence/source-image.txt" "$runtime/evidence/target-image.txt"
{
  printf 'docker_server_version='
  docker version --format '{{.Server.Version}}'
  printf 'requested_binding='
  docker inspect --format '{{json .HostConfig.PortBindings}}' "$target_engine"
  printf 'effective_binding='
  docker inspect --format '{{json .NetworkSettings.Ports}}' "$target_engine"
} > "$runtime/evidence/target-network.txt"
docker network inspect --format '{{.Internal}}' "$(docker network ls -q --filter "label=com.docker.compose.project=$dst_project")" | grep -x true >> "$runtime/evidence/restore-checks.txt"
if ! curl --max-time 5 -fsS "http://127.0.0.1:$dst_port/health" > "$runtime/evidence/target-health.json" 2>/dev/null; then
  printf 'target_host_port_unreachable_directly=true\nconsumer_transport=host-loopback-to-docker-exec-to-engine-loopback\n' >> "$runtime/evidence/restore-checks.txt"
  node "$repo/qa/exploratory/self-host-recovery/loopback-relay.mjs" "$target_engine" "$dst_port" > "$runtime/relay.log" 2>&1 &
  relay_pid=$!
  for i in $(seq 1 12); do
    if curl --max-time 3 -fsS "http://127.0.0.1:$dst_port/health" > "$runtime/evidence/target-health.json" 2>/dev/null; then break; fi
    sleep 1
  done
fi
curl --max-time 5 -fsS "http://127.0.0.1:$dst_port/ready" > "$runtime/evidence/target-ready.json"
QA_BASE="http://127.0.0.1:$dst_port" node "$journey" target
QA_BASE="http://127.0.0.1:$src_port" node "$journey" source-final
if [[ "$linked" != 1 ]]; then
cmp "$runtime/evidence/source-after-key-failure.json" "$runtime/evidence/source-final.json"
printf 'source_readbacks_identical_after_failed_and_successful_restore=true\n' >> "$runtime/evidence/restore-checks.txt"
fi
if [[ "$linked" == 1 ]]; then
  printf 'Evidence directory: %s\n' "$QA_BACKUP_EVIDENCE"
else
  printf 'Evidence directory: %s\n' "$runtime/evidence"
fi
