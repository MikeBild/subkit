#!/usr/bin/env bash
# Configure generic OIDC only through the signed release CLI's runtime API.
# This helper deliberately persists its short-lived CLI profile below QA_FIXTURE_ROOT.
set -euo pipefail
umask 077

: "${QA_RUNTIME:?job-scoped runtime is required}"
: "${QA_FIXTURE_ROOT:?isolated fixture root is required}"
: "${QA_CLI:?signed release CLI path is required}"
: "${QA_ENGINE_ORIGIN:?loopback Engine origin is required}"
: "${QA_OIDC_ISSUER:?loopback provider issuer is required}"
: "${QA_BOOTSTRAP_TOKEN:?one-time bootstrap token is required}"

case "${QA_FIXTURE_ROOT}" in "${QA_RUNTIME}"/*) ;; *) echo "Fixture root must be scoped below QA_RUNTIME." >&2; exit 2;; esac
[[ -x "${QA_CLI}" ]] || { echo "Signed CLI is not executable." >&2; exit 2; }
[[ "${QA_ENGINE_ORIGIN}" =~ ^http://(127\.0\.0\.1|localhost):[0-9]+$ ]] || {
  echo "Engine origin must be loopback." >&2; exit 2;
}
[[ "${QA_OIDC_ISSUER}" =~ ^http://127\.0\.0\.1:[0-9]+$ ]] || {
  echo "OIDC issuer must be loopback." >&2; exit 2;
}
case "${QA_READBACK_KEY_FILE:-${QA_FIXTURE_ROOT}/}" in "${QA_FIXTURE_ROOT}"/*) ;; *)
  echo "The readback key file must be below QA_FIXTURE_ROOT." >&2; exit 2;; esac

cli_home="${QA_FIXTURE_ROOT}/cli-home"
mkdir -p "${cli_home}"
chmod 700 "${cli_home}"
export HOME="${cli_home}"
profile_args=(--engine-url "${QA_ENGINE_ORIGIN}")
stage=cli_init
stage_receipt="${QA_RUNTIME}/evidence/bundled-server-runtime-oidc-stage.json"
record_stage_failure() {
  local status=$?
  trap - EXIT
  if [[ -n "${raw_readback:-}" ]]; then rm -f "$raw_readback"; fi
  if [[ "${stage}" != complete ]]; then
    printf '{"status":"failed","stage":"%s","exit":%s,"raw_output_retained":false}\n' \
      "${stage}" "${status}" > "${stage_receipt}"
  fi
  exit "${status}"
}
trap record_stage_failure EXIT

# Bootstrap with the Engine's documented loopback setup endpoint. The returned
# disposable key stays only in this process environment; unlike `cli init`, this
# does not invoke platform profile/keychain persistence on macOS.
stage=bootstrap_setup
# Retry only while another first start is still running (409 in_progress); record the HTTP
# status and the documented error code of every attempt, never the body or the token.
setup_body="${QA_FIXTURE_ROOT}/setup-response.json"
setup_attempts="${QA_RUNTIME}/evidence/bundled-server-setup-attempts.jsonl"
: > "${setup_attempts}"
for attempt in $(seq 1 20); do
  status=$(jq -nc --arg token "${QA_BOOTSTRAP_TOKEN}" \
    --arg email 'desktop-fixture@example.test' \
    '{token:$token,admin_email:$email,tenant_name:"QA Desktop Fixture",llm_provider:"mock",llm_api_key:"fixture-not-used"}' |
    curl --noproxy '*' --silent --show-error --output "${setup_body}" --write-out '%{http_code}' \
      "${QA_ENGINE_ORIGIN}/v1/setup" --header 'content-type: application/json' --data-binary @-) || status=000
  code=$(jq -r '.code // empty' "${setup_body}" 2>/dev/null || true)
  jq -nc --argjson attempt "$attempt" --arg status "$status" --arg code "$code" \
    '{attempt:$attempt,status:($status|tonumber? // 0),code:$code}' >> "${setup_attempts}"
  [[ "$status" == 200 || "$status" == 201 ]] && break
  [[ "$status" == 409 && "$code" == in_progress ]] || [[ "$status" == 000 || "$status" == 503 ]] || break
  sleep 3
done
[[ "$status" == 200 || "$status" == 201 ]] || { rm -f "${setup_body}"; exit 22; }
bootstrap_response="$(cat "${setup_body}")"
rm -f "${setup_body}"
export SUBKIT_API_KEY="$(printf '%s' "${bootstrap_response}" | jq -er '.api_key | select(type=="string" and length>0)')"
export SUBKIT_ENGINE_URL="${QA_ENGINE_ORIGIN}"
# Record only the expected workspace fingerprint for later independent readback.
printf '%s' "${bootstrap_response}" | python3 -c 'import hashlib,json,sys; value=json.load(sys.stdin).get("tenant_id"); print(hashlib.sha256(value.encode()).hexdigest() if isinstance(value,str) and value else "")' \
  > "${QA_FIXTURE_ROOT}/expected-workspace.sha256"
if [[ "${QA_VAULT_NIGHTLY:-}" == 1 ]]; then
  # The isolated fixture owns this key and removes config/ on exit.
  printf '%s' "${bootstrap_response}" | jq -ec '{api_key,user_id,tenant_id}' > "${QA_FIXTURE_ROOT}/config/vault-setup.json"
fi
if [[ -n "${QA_READBACK_KEY_FILE:-}" ]]; then
  # bug #1581: the bootstrap workspace key is the fixture's readback key (QA_SIGNIN_READBACK_KEY).
  # Only the 0600 file below the fixture root holds it; the fixture's cleanup removes it.
  stage=readback_key
  printf '%s' "${SUBKIT_API_KEY}" > "${QA_READBACK_KEY_FILE}"
  chmod 600 "${QA_READBACK_KEY_FILE}"
fi
unset bootstrap_response

stage=provider_payload
provider_json="$(node - "${QA_OIDC_ISSUER}" <<'NODE'
const issuer = process.argv[2];
process.stdout.write(JSON.stringify([{
  protocol: "api_key",
  id: "api-key",
  label: "SubKit API key"
}, {
  protocol: "oidc",
  id: "qa-oidc",
  label: "QA identity provider",
  issuer_url: issuer,
  client_id: "qa-desktop-fixture",
  scopes: "openid profile email",
  tenant_slug: "qa-desktop-fixture",
  signup_policy: "existing_tenant",
  link_by_email: true
}]));
NODE
)"
stage=settings_public_base_url
"${QA_CLI}" settings set server.public_base_url "\"${QA_ENGINE_ORIGIN}\"" "${profile_args[@]}" >/dev/null
stage=settings_auth_providers
"${QA_CLI}" settings set auth.providers "${provider_json}" "${profile_args[@]}" >/dev/null

# Read the effective runtime value through the same public release CLI. The
# uploaded receipt records shape only—not URLs, tokens, API keys, or raw config.
stage=settings_readback
readback="${QA_FIXTURE_ROOT}/runtime-auth-readback.json"
raw_readback="${QA_FIXTURE_ROOT}/runtime-auth-readback.raw"
verify_readback() {
node -e '
const fs = require("fs");
const [rawPath, outPath, shapePath] = process.argv.slice(1);
let parsed;
try { parsed = JSON.parse(fs.readFileSync(rawPath, "utf8")); } catch { process.exit(1); }
const values = parsed && parsed.value;
const matches = (id, protocol) => Array.isArray(values)
  && values.some((provider) => provider?.id === id && provider.protocol === protocol);
const sources = ["override", "tenant", "global", "default"];
fs.writeFileSync(shapePath, JSON.stringify({
  value_type: Array.isArray(values) ? "array" : typeof values,
  provider_count: Array.isArray(values) ? values.length : null,
  api_key_present: matches("api-key", "api_key"),
  oidc_present: matches("qa-oidc", "oidc"),
  requires_restart: parsed?.meta?.requiresRestart === true,
  source: sources.includes(parsed?.meta?.source) ? parsed.meta.source : "other"
}, null, 2) + "\n", { mode: 0o600 });
if (!Array.isArray(values) || values.length !== 2) process.exit(1);
const apiKey = values.find((provider) => provider?.id === "api-key" && provider.protocol === "api_key");
const oidc = values.find((provider) => provider?.id === "qa-oidc" && provider.protocol === "oidc");
if (!apiKey || !oidc) process.exit(1);
const out = {
  status: "verified",
  configured_via: "signed_release_cli_runtime_settings",
  setting: "auth.providers",
  provider_count: values.length,
  providers: [{ id: apiKey.id, protocol: apiKey.protocol }, { id: oidc.id, protocol: oidc.protocol }],
  raw_value_retained: false
};
fs.writeFileSync(outPath, JSON.stringify(out, null, 2) + "\n", { mode: 0o600 });
' "${raw_readback}" "${readback}" "${QA_RUNTIME}/evidence/bundled-server-runtime-oidc-shape.json"
}

# The active revision can be published before the process refreshes its
# effective settings. Poll the normal read without reapplying either write.
for attempt in $(seq 1 16); do
  stage=settings_readback
  "${QA_CLI}" settings get auth.providers --json "${profile_args[@]}" > "${raw_readback}"
  stage=readback_shape
  if verify_readback; then break; fi
  if [[ "$attempt" == 16 ]]; then exit 1; fi
  sleep 1
done
printf '{"effective_read_attempts":%s}\n' "$attempt" > "${QA_RUNTIME}/evidence/bundled-server-runtime-oidc-poll.json"
rm -f "${raw_readback}"
test -s "${readback}"
stage=complete
printf '%s\n' '{"status":"verified","stage":"complete","raw_output_retained":false}' > "${stage_receipt}"
cp "${readback}" "${QA_RUNTIME}/evidence/bundled-server-runtime-auth.json"
printf '%s\n' "Runtime OIDC configuration read back through signed release CLI."
