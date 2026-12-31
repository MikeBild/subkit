#!/usr/bin/env bash
# The PostgreSQL this journey owns, so it can stop and start it without touching a shared database.
#   source database.sh; doctor_database_mode     prints compose, server or nothing (no way to own a database)
#                       doctor_database_create   server mode: a new server on a free loopback port
#                       doctor_database_remove   server mode: stops the server and deletes its files
#   bash database.sh stop|start                  only PostgreSQL (called by journey.mjs)
# compose: the release's Compose service of the launcher project. server: the newest installed PostgreSQL binaries
# (QA_POSTGRES_BIN overrides the folder).

doctor_postgres_bin() {
  local dir
  for dir in "${QA_POSTGRES_BIN:-}" $(printf '%s\n' /usr/lib/postgresql/*/bin | sort -rV); do
    if [[ -n "$dir" && -x "$dir/initdb" && -x "$dir/pg_ctl" ]]; then printf '%s\n' "$dir"; return; fi
    [[ -z "${QA_POSTGRES_BIN:-}" ]] || return 0
  done
}

doctor_database_mode() {
  if docker info >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then echo compose
  elif [[ -n "$(doctor_postgres_bin)" ]]; then echo server
  fi
}

doctor_free_port() {
  python3 -c "import socket; s=socket.socket(); s.bind(('127.0.0.1', 0)); print(s.getsockname()[1])"
}

doctor_database_create() {
  export QA_DOCTOR_PG_BIN QA_DOCTOR_PG_DIR
  QA_DOCTOR_PG_BIN=$(doctor_postgres_bin)
  QA_DOCTOR_PG_DIR=$(mktemp -d)
  (umask 077; printf '%s\n' "${SUBKIT_DB_PASSWORD:?}" > "$QA_DOCTOR_PG_DIR/password")
  "$QA_DOCTOR_PG_BIN/initdb" -D "$QA_DOCTOR_PG_DIR/data" -U subkit -A scram-sha-256 --pwfile="$QA_DOCTOR_PG_DIR/password" \
    --no-locale -E UTF8 > "$QA_DOCTOR_PG_DIR/initdb.log" 2>&1 || return 1
  rm -f "$QA_DOCTOR_PG_DIR/password"
  doctor_database_control start
}

doctor_database_control() {
  if [[ -n "${QA_DOCTOR_PG_DIR:-}" ]]; then
    case "$1" in
      start) "$QA_DOCTOR_PG_BIN/pg_ctl" -D "$QA_DOCTOR_PG_DIR/data" -l "$QA_DOCTOR_PG_DIR/server.log" -w -t 60 \
        -o "-c listen_addresses=127.0.0.1 -c port=${SUBKIT_DB_PORT:?} -c unix_socket_directories=''" start >/dev/null 9>&- ;;
      stop) "$QA_DOCTOR_PG_BIN/pg_ctl" -D "$QA_DOCTOR_PG_DIR/data" -m fast -w -t 60 stop >/dev/null ;;
      *) return 2 ;;
    esac
    return
  fi
  local -a compose=(docker compose -p "${QA_LAUNCHER_PROJECT:?}" -f "${QA_RUNTIME:?}/evidence/docker-compose.yml")
  case "$1" in
    start) "${compose[@]}" up -d --wait --wait-timeout 90 postgres ;;
    stop) "${compose[@]}" stop postgres ;;
    *) return 2 ;;
  esac
}

doctor_database_remove() {
  [[ -n "${QA_DOCTOR_PG_DIR:-}" ]] || return 0
  if "$QA_DOCTOR_PG_BIN/pg_ctl" -D "$QA_DOCTOR_PG_DIR/data" status >/dev/null 2>&1; then
    doctor_database_control stop || return 1
  fi
  rm -r -- "$QA_DOCTOR_PG_DIR"
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  set -euo pipefail
  doctor_database_control "${1:?Supply stop or start}"
fi
