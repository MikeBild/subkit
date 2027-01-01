#!/usr/bin/env bash
# QA-14516 web-watcher journeys (synthetic OpenAI/Anthropic web search, synthetic Gmail mailbox) on one server-mode Engine from the release pin (qa/lib/launcher.sh):
#   bash qa/cockpit/qa14516-web-watcher/local.sh <evidence directory> [reservation.json]
set -euo pipefail
root=$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)
source "$root/qa/release-pin.sh"
source "$root/qa/lib/launcher.sh"
reservation=${2:-${1:?Supply a reserved evidence directory}/reservation.json}
# Preserve prior evidence while ensuring this invocation cannot reuse a stale pass.
if [[ -f "$reservation" && -f "$1/result.json" ]]; then
  previous_receipt=$(mktemp "$1/result.previous.XXXXXX.json")
  mv -- "$1/result.json" "$previous_receipt"
fi
qa_launcher_begin "$root/qa/cockpit/qa14516-web-watcher" "$1" "$reservation"
export QA_ONLY
QA_ONLY=$(jq -r '.selectedCases // (.goals | keys) | join(" ")' "$reservation")
# An environment that cannot run the suite writes one blocked verdict per selected journey and exits 77.
blocked() {
  jq -n --arg ids "$QA_ONLY" --arg reason "$1" \
    '{status:"blocked",attempts:[($ids | split(" ")[]) | {id:.,status:"blocked",reason:$reason}]}' > "$QA_RESULTS/result.json"
  exit 77
}
# The readiness probes are the QA-14473 ones: same external services, same blocked receipts.
probes="$root/qa/mcp/qa14473"
# The Engine-log check is the QA-14475 one: claimed calls and executions, Cockpit traffic counted.
verify="$root/qa/cockpit/qa14475/verify.py"
sha256sum "$QA_JOURNEY_DIR"/{cases,author,provider,mailbox}.mjs "$QA_JOURNEY_DIR/gmail-host.py" "$verify" "$probes/storage-ready.mjs" "$probes/database-ready.mjs" >> "$QA_RESULTS/harness.sha256"
compose_available() { docker info >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; }
if [[ -z "${QA_EXTERNAL_DATABASE_URL:-}" ]] && ! compose_available; then
  blocked 'PostgreSQL is unavailable: configure QA_EXTERNAL_DATABASE_URL or provide a working Docker Compose environment.'
fi
if [[ -n "${QA_EXTERNAL_DATABASE_URL:-}" ]]; then
  database_status=0
  bun "$probes/database-ready.mjs" >/dev/null 2>&1 || database_status=$?
  if [[ $database_status == 77 ]]; then
    blocked 'PostgreSQL is unavailable: the configured external database did not complete a readiness query. Restore connectivity and database access, then retry.'
  elif [[ $database_status != 0 ]]; then
    echo 'PostgreSQL readiness check could not execute.' >&2
    exit "$database_status"
  fi
fi
if [[ -n "${QA_EXTERNAL_OBJECT_STORAGE_ENDPOINT:-}" ]]; then
  for binding in QA_EXTERNAL_OBJECT_STORAGE_BUCKET QA_EXTERNAL_OBJECT_STORAGE_ACCESS_KEY_ID QA_EXTERNAL_OBJECT_STORAGE_SECRET_ACCESS_KEY; do
    [[ -n "${!binding:-}" ]] || blocked "Object storage is unavailable: configure $binding for the external S3-compatible store."
  done
  bun "$probes/storage-ready.mjs" || blocked 'Object storage is unavailable: the configured external bucket could not be read. Restore service connectivity and bucket access, then retry.'
elif ! compose_available; then
  blocked 'Object storage is unavailable: configure QA_EXTERNAL_OBJECT_STORAGE_ENDPOINT and its bucket/credentials or provide a working Docker Compose environment.'
fi
# The Cockpit steps need a real Chromium.
qa_launcher_require_chromium
python3 qa/release.py resolve-tag "$QA_PIN_TAG"
qa_launcher_assert_release "$QA_PIN_COMMIT"
# The Engine gets its own network namespace, in which gmail.googleapis.com is the synthetic mailbox. Ubuntu 24.04 forbids
# unprivileged namespaces by default; a hosted runner is disposable, so only there the setting is lifted.
if ! python3 "$QA_JOURNEY_DIR/gmail-host.py" --probe >/dev/null 2>&1 && [[ "${GITHUB_ACTIONS:-}" == true ]]; then
  sudo -n sysctl -qw kernel.apparmor_restrict_unprivileged_userns=0 || true
fi
namespace_cause=$(python3 "$QA_JOURNEY_DIR/gmail-host.py" --probe 2>&1) ||
  blocked "The synthetic mailbox cannot answer as gmail.googleapis.com: this host allows no unprivileged network namespace (${namespace_cause:-no cause given}). Allow unprivileged user namespaces, then retry."
# The synthetic mailbox answers as gmail.googleapis.com: a certificate of a run-local CA that only this Engine trusts, and
# a network namespace for the Engine (gmail-host.py) in which that name leads to the mailbox and nothing to the internet.
# Keys and CA disappear with $QA_RUNTIME.
tls="$QA_RUNTIME/gmail-tls"
mkdir -p "$tls"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=Synthetic QA-14516 mailbox CA' \
  -addext 'basicConstraints=critical,CA:TRUE' -addext 'keyUsage=critical,keyCertSign' \
  -keyout "$tls/ca.key" -out "$tls/ca.pem" 2>/dev/null
openssl req -newkey rsa:2048 -nodes -subj '/CN=gmail.googleapis.com' -keyout "$tls/gmail.key" -out "$tls/gmail.csr" 2>/dev/null
printf 'subjectAltName=DNS:gmail.googleapis.com\nextendedKeyUsage=serverAuth\n' > "$tls/gmail.ext"
openssl x509 -req -days 1 -in "$tls/gmail.csr" -CA "$tls/ca.pem" -CAkey "$tls/ca.key" -CAcreateserial \
  -extfile "$tls/gmail.ext" -out "$tls/gmail.pem" 2>/dev/null
read -r QA_GMAIL_MAILBOX_PORT QA_GMAIL_PROVIDER_PORT < <(python3 -c "import socket
held = [socket.create_server(('127.0.0.1', 0)) for _ in range(2)]
print(*(row.getsockname()[1] for row in held))")
export QA_GMAIL_MAILBOX_PORT QA_GMAIL_PROVIDER_PORT QA_GMAIL_TLS_CERT="$tls/gmail.pem" QA_GMAIL_TLS_KEY="$tls/gmail.key"
export QA_ENGINE_EXTRA_CA_CERTS="$tls/ca.pem"
QA_ENGINE_WRAPPER=(python3 "$QA_JOURNEY_DIR/gmail-host.py" --mailbox "$QA_GMAIL_MAILBOX_PORT" --provider "$QA_GMAIL_PROVIDER_PORT" --)
QA_DEPLOYMENT_MODE=server qa_launcher_start_engine --allow-mock --mock-provider
node "$QA_JOURNEY_DIR/journey.mjs"

python3 "$verify" "$QA_RUNTIME/engine.raw" "$QA_RESULTS"
if jq -e 'any(.attempts[]; .status == "blocked")' "$QA_RESULTS/result.json" >/dev/null; then
  exit 77
fi
