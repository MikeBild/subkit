#!/usr/bin/env bash

set -eu

target_image="postgres:19.0-trixie@sha256:4ea94de574c17f0372722806c949757050fbb1cd7648410fe45d6bba275cc00e"
backup_dir=${1:-}
override_file=docker-compose.override.yml
volume_override_file=docker-compose.pg19-volume.yml
lock_dir=.subkit-pg19-upgrade.lock
created_override=
created_volume=
override_candidate=
volume_override_candidate=
created_volume_override=
lock_acquired=
engine_stopped=

usage() {
  echo "Usage: $0 /absolute/path/to/private-backup-directory" >&2
  exit 64
}

fail() {
  echo "PostgreSQL 19 upgrade stopped: $*" >&2
  exit 1
}

rollback() {
  status=$?
  if [ "$status" -ne 0 ]; then
    if [ -n "$created_override" ]; then
      docker compose stop postgres >/dev/null 2>&1 || true
      rm -f "$override_file"
    fi
    if [ -n "$override_candidate" ]; then
      rm -f "$override_candidate"
    fi
    if [ -n "$volume_override_candidate" ]; then
      rm -f "$volume_override_candidate"
    fi
    if [ -n "$created_volume_override" ]; then
      rm -f "$volume_override_file"
    fi
    if [ -n "$engine_stopped" ]; then
      echo "The PostgreSQL 18 volume was not modified." >&2
      if [ -n "$created_volume" ]; then
        echo "The incomplete PostgreSQL 19 volume remains at $created_volume for inspection." >&2
      fi
      echo "The engine remains stopped; review the error before starting the original installation." >&2
    fi
  fi
  if [ -n "$lock_acquired" ]; then
    rmdir "$lock_dir"
  fi
  exit "$status"
}

trap rollback EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

[ "$#" -eq 1 ] || usage
[ -z "${COMPOSE_FILE:-}" ] || fail "COMPOSE_FILE is set; run from the installation directory without a custom Compose file"
[ -z "${COMPOSE_PROJECT_NAME:-}" ] || fail "COMPOSE_PROJECT_NAME is set; run with the installation's default project name"
[ -f docker-compose.yml ] && [ ! -L docker-compose.yml ] || fail "a regular docker-compose.yml is required"
for candidate in compose.yml compose.yaml docker-compose.yaml docker-compose.override.yml docker-compose.override.yaml compose.override.yml compose.override.yaml docker-compose.pg19-volume.yml; do
  [ ! -e "$candidate" ] && [ ! -L "$candidate" ] || fail "$candidate already exists; do not overwrite an operator override"
done
case "$backup_dir" in
  /*) ;;
  *) usage ;;
esac
[ ! -e "$backup_dir" ] && [ ! -L "$backup_dir" ] || fail "backup directory already exists: $backup_dir"
[ ! -e "$lock_dir" ] && [ ! -L "$lock_dir" ] || fail "another upgrade lock exists: $lock_dir"

umask 077
mkdir "$lock_dir"
lock_acquired=1
mkdir -m 700 "$backup_dir"
cp docker-compose.yml "$backup_dir/docker-compose.pg18.yml"

postgres_ids=$(docker compose ps -aq postgres)
set -- $postgres_ids
[ "$#" = 1 ] || fail "expected exactly one PostgreSQL container in this Compose project"
postgres_id=$1
[ "$(docker inspect --format '{{.State.Running}}' "$postgres_id")" = true ] || fail "the existing PostgreSQL 18 container must be running"
working_dir=$(pwd -P)
[ "$(docker inspect --format '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' "$postgres_id")" = "$working_dir" ] || fail "the PostgreSQL container belongs to a different Compose working directory"
[ "$(docker inspect --format '{{index .Config.Labels "com.docker.compose.service"}}' "$postgres_id")" = postgres ] || fail "the selected container is not the PostgreSQL service"
case ",$(docker inspect --format '{{index .Config.Labels "com.docker.compose.project.config_files"}}' "$postgres_id")," in
  *,"$working_dir/docker-compose.yml",*) ;;
  *) fail "the PostgreSQL container does not use this docker-compose.yml" ;;
esac
old_mount=$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Type}}:{{.Name}}{{end}}{{end}}' "$postgres_id")
case "$old_mount" in
  volume:*) old_volume=${old_mount#volume:} ;;
  *) fail "the PostgreSQL data mount is not a named volume" ;;
esac
[ -n "$old_volume" ] || fail "could not identify the existing PostgreSQL data volume"

old_version=$(docker compose exec -T postgres sh -ec 'cat "$PGDATA/PG_VERSION"')
[ "$old_version" = "18" ] || fail "expected PostgreSQL 18 data, found PostgreSQL $old_version"

docker compose stop engine
engine_stopped=1
docker compose exec -T postgres pg_dumpall --globals-only -U subkit > "$backup_dir/postgres-18-globals.sql"
docker compose exec -T -e PGOPTIONS='-c subkit.rls_scope=system' postgres \
  pg_dump --enable-row-security --create -U subkit -d subkit -Fc > "$backup_dir/postgres-18.dump"
test -s "$backup_dir/postgres-18-globals.sql" || fail "the PostgreSQL globals dump is empty"
test -s "$backup_dir/postgres-18.dump" || fail "the PostgreSQL dump is empty"
if command -v sha256sum >/dev/null 2>&1; then
  sha256sum "$backup_dir/postgres-18-globals.sql" "$backup_dir/postgres-18.dump" > "$backup_dir/SHA256SUMS"
else
  shasum -a 256 "$backup_dir/postgres-18-globals.sql" "$backup_dir/postgres-18.dump" > "$backup_dir/SHA256SUMS"
fi
bootstrap_role_lines=$(grep -cx 'CREATE ROLE subkit;' "$backup_dir/postgres-18-globals.sql" || true)
[ "$bootstrap_role_lines" = 1 ] || fail "expected exactly one CREATE ROLE subkit statement in the globals dump"
sed '/^CREATE ROLE subkit;$/d' "$backup_dir/postgres-18-globals.sql" > "$backup_dir/postgres-18-globals.restore.sql"
test -s "$backup_dir/postgres-18-globals.restore.sql" || fail "the PostgreSQL globals restore copy is empty"
printf '%s\n' "$old_volume" > "$backup_dir/postgres-18-volume-name"
chmod 600 "$backup_dir"/*

docker compose stop postgres
created_volume="${old_volume}-pg19-$(date -u +%Y%m%d%H%M%S)-$$"
docker volume create "$created_volume" >/dev/null

override_candidate=$(mktemp "${override_file}.XXXXXX")
cat > "$override_candidate" <<EOF
services:
  postgres:
    image: $target_image
    environment:
      POSTGRES_USER: subkit
      POSTGRES_DB: postgres
volumes:
  subkit_pgdata:
    name: $created_volume
EOF
mv "$override_candidate" "$override_file"
override_candidate=
created_override=1
volume_override_candidate=$(mktemp "${volume_override_file}.XXXXXX")
cat > "$volume_override_candidate" <<EOF
volumes:
  subkit_pgdata:
    name: $created_volume
EOF
mv "$volume_override_candidate" "$volume_override_file"
volume_override_candidate=
created_volume_override=1

docker compose pull postgres
docker compose up -d --wait postgres
target_id=$(docker compose ps -q postgres)
target_volume=$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}' "$target_id")
[ "$target_volume" = "$created_volume" ] || fail "PostgreSQL 19 did not use the new volume"
target_version=$(docker compose exec -T postgres psql -U subkit -d postgres -Atqc 'show server_version_num')
case "$target_version" in
  19*) ;;
  *) fail "PostgreSQL 19 did not start before restore (server_version_num=$target_version)" ;;
esac
target_data_version=$(docker compose exec -T postgres sh -ec 'cat "$PGDATA/PG_VERSION"')
[ "$target_data_version" = 19 ] || fail "PostgreSQL 19 data directory was not initialized"
docker compose exec -T postgres psql --set ON_ERROR_STOP=1 -U subkit -d postgres < "$backup_dir/postgres-18-globals.restore.sql"
docker compose exec -T -e PGOPTIONS='-c subkit.rls_scope=system' postgres \
  pg_restore --exit-on-error --create -U subkit -d postgres < "$backup_dir/postgres-18.dump"
new_version=$(docker compose exec -T postgres psql -U subkit -d subkit -Atqc 'show server_version_num')
case "$new_version" in
  19*) ;;
  *) fail "PostgreSQL 19 did not start after restore (server_version_num=$new_version)" ;;
esac

echo "PostgreSQL 19 restore succeeded. The engine remains stopped for operator review."
echo "PostgreSQL 18 data remains in volume: $old_volume"
echo "PostgreSQL 19 data is in volume: $created_volume"
echo "Private dump: $backup_dir/postgres-18.dump"
echo "Replace the temporary $override_file with $volume_override_file after installing the PostgreSQL 19 Compose release."
