#!/usr/bin/env bash
# Nightly Web Clipper suite on a disposable GitHub-hosted Linux runner.
# Resolves the newest signed SubKit release, verifies the Clipper ZIP and the
# Engine image against the signed checksum manifest, starts the released Engine,
# runs suite.mjs and checks every claimed operation against the Engine log.
# Exit codes: 0 every journey reached a verdict with verified evidence,
#             1 a journey is blocked or evidence is unverified, 2 setup failed.
set -euo pipefail
umask 077
prerequisite() { echo "clipper-nightly cannot run here: $*" >&2; exit 77; }
[[ "${RUNNER_ENVIRONMENT:-}" == github-hosted && "${RUNNER_OS:-}" == Linux ]] ||
  prerequisite "needs a disposable GitHub-hosted Linux runner"
for tool in xdotool import gdbus certutil ss sudo ip6tables; do
  command -v "$tool" >/dev/null || prerequisite "$tool is not installed"
done
[[ -f /usr/share/dbus-1/services/org.a11y.Bus.service ]] || prerequisite "at-spi2-core is not installed"
/usr/bin/python3 -c 'import pyatspi' 2>/dev/null || prerequisite "python3-pyatspi is not installed"
(cd qa/exploratory/clipper-hosted && node --input-type=module -e "
  import { existsSync, readFileSync } from 'node:fs';
  const { chromium } = await import('playwright');
  const wanted = JSON.parse(readFileSync('package.json', 'utf8')).dependencies.playwright;
  const installed = JSON.parse(readFileSync('node_modules/playwright/package.json', 'utf8')).version;
  process.exit(installed === wanted && existsSync(chromium.executablePath()) ? 0 : 1);
" 2>/dev/null) || prerequisite "the pinned Playwright and its Chromium are not installed in qa/exploratory/clipper-hosted"
if [[ -z "${DISPLAY:-}" ]]; then
  command -v xvfb-run >/dev/null && command -v dbus-run-session >/dev/null ||
    prerequisite "no X display and no xvfb-run with dbus-run-session"
  exec xvfb-run -a -s '-screen 0 1280x1024x24' dbus-run-session -- \
    bash qa/exploratory/clipper-hosted/start-native-accessibility.sh bash "$0" "$@"
fi
runtime=$(mktemp -d)
export QA_RUNTIME="$runtime" QA_EVIDENCE="${QA_EVIDENCE:-$PWD/evidence/clipper-nightly}"
mkdir -p "$QA_EVIDENCE" "$runtime/extension"
project="subkit-clipper-nightly-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"
compose=(docker compose -p "$project" -f "$runtime/evidence/docker-compose.yml")
retry() { # retry <attempts> <command...>: only for downloads, never for product checks
  local attempts=$1 n=1; shift
  until "$@"; do
    (( n >= attempts )) && return 1
    sleep $(( n * 20 )); n=$(( n + 1 ))
  done
}
cleanup() {
  local rc=$?
  trap - EXIT
  if [ -f "$runtime/evidence/docker-compose.yml" ]; then
    "${compose[@]}" logs --no-color --no-log-prefix engine 2>/dev/null |
      python3 qa/evidence.py events > "$QA_EVIDENCE/engine-events.jsonl" || true
    source qa/provider-suites/compose-teardown.sh
    qa_provider_compose_teardown "$project" "$QA_EVIDENCE/teardown.json" "${compose[@]}"
    [[ "$QA_PROVIDER_CLEANUP_VERIFIED" == true && "$QA_PROVIDER_REMAINING_RESOURCES" == 0 ]] || rc=1
  fi
  rm -rf "$runtime"
  exit "$rc"
}
trap cleanup EXIT

# The pinned release under test (qa/coverage/release-pin.json, moved to the newest signed
# release by qa/coverage/repin-step.sh), verified against its signed manifest. GitHub's
# "latest" pointer can lag a fresh release, so it is not used here.
pinned=$(jq -er .tag qa/coverage/release-pin.json)
retry 3 env GITHUB_OUTPUT="$runtime/resolve-output" python3 qa/release.py resolve-tag "$pinned" || exit 2
release_json="$runtime/evidence/release.json"
tag=$(jq -er .tag "$release_json")
commit=$(jq -er .product_commit "$release_json")
version=$(QA_RELEASE_TAG="$tag" QA_VERSION="" QA_RELEASE=$(<"$release_json") python3 qa/lib/subject_version.py)
export QA_RELEASE_TAG="$tag" QA_VERSION="$version" QA_PRODUCT_COMMIT="$commit"
archive="$runtime/subkit-clipper.zip"
if [[ $(jq -r '.subject // "release"' "$release_json") == main ]]; then
  cp "$(jq -er .assets_dir "$release_json")/subkit-clipper.zip" "$archive" || exit 2
else
  retry 3 curl -fsSL --max-time 90 "https://github.com/MikeBild/subkit/releases/download/$tag/subkit-clipper.zip" -o "$archive" || exit 2
fi
digest=$(jq -er '.asset_digests["subkit-clipper.zip"]' "$release_json")
printf '%s  %s\n' "${digest#sha256:}" "$archive" | sha256sum -c - || exit 2
unzip -q "$archive" -d "$runtime/extension"
cp "$runtime/evidence/"{release.json,SHA256SUMS} "$QA_EVIDENCE/"
[[ ! -f "$runtime/evidence/SHA256SUMS.sig" ]] || cp "$runtime/evidence/SHA256SUMS.sig" "$QA_EVIDENCE/"
sha256sum "$archive" | awk '{print $1, " subkit-clipper.zip"}' >"$QA_EVIDENCE/loaded-archive.txt"
# Expected behavior comes from the user guide at the release commit.
export QA_GUIDE_PATH="$runtime/web-clipper.en.md"
retry 3 curl -fsSL --max-time 30 "https://raw.githubusercontent.com/MikeBild/subkit/$commit/apps/engine/src/http/reference/web-clipper.en.md" \
  -o "$QA_GUIDE_PATH" || exit 2
sha256sum "$QA_GUIDE_PATH" | awk '{print $1, " web-clipper.en.md"}' >"$QA_EVIDENCE/guide.sha256"

export SUBKIT_IMAGE SUBKIT_HOST_PORT=18086 SUBKIT_DB_PORT=15439 BIND_ADDRESS=127.0.0.1
SUBKIT_IMAGE=$(jq -r .engine_image "$release_json")
export QA_BASE=http://127.0.0.1:$SUBKIT_HOST_PORT
export SUBKIT_BOOTSTRAP_KEY="$(openssl rand -hex 32)"
export SUBKIT_DB_PASSWORD="$(openssl rand -hex 20)"
export MASTER_KEY="$(openssl rand -hex 32)"
docker image inspect "$SUBKIT_IMAGE" >/dev/null 2>&1 || retry 2 docker pull -q "$SUBKIT_IMAGE" >/dev/null || exit 2
SUBKIT_ALLOW_MOCK=1 "${compose[@]}" up -d --wait --wait-timeout 180 >"$runtime/compose.log" 2>&1 || { tail -20 "$runtime/compose.log"; exit 2; }
engine=$("${compose[@]}" ps -q engine)
docker inspect --format '{{.Config.Image}} {{.Image}}' "$engine" >"$QA_EVIDENCE/running-engine.txt"
docker exec "$engine" sha256sum /usr/local/bin/engine.bin >>"$QA_EVIDENCE/running-engine.txt"
grep -qF "$(awk '$2=="engine_linux_x64"{print $1}' "$runtime/evidence/SHA256SUMS")" "$QA_EVIDENCE/running-engine.txt" || {
  echo "running engine binary does not match the signed engine_linux_x64 checksum" >&2; exit 2; }
curl -fsS "$QA_BASE/ready" >/dev/null

ln -sfn ../clipper-hosted/node_modules qa/exploratory/clipper-nightly/node_modules
suite_exit=0
# Hard stop a little after the suite's own time budget so the Engine-log check,
# teardown and report always run.
# Use the fixture’s strict per-runner isolation only in this disposable hosted process.
QA_CLIPPER_IPV6_ISOLATION=ip6tables timeout --kill-after=10 $(( ${QA_SUITE_BUDGET_SECONDS:-540} + 90 )) node qa/exploratory/clipper-nightly/suite.mjs || suite_exit=$?
# Evidence quality rule 1: timestamped Engine log with route and status, matched per journey.
"${compose[@]}" logs --no-color --no-log-prefix engine 2>/dev/null |
  python3 qa/cloud/audit-engine-evidence.py >"$QA_EVIDENCE/engine.jsonl"
python3 qa/exploratory/clipper-nightly/check-journeys.py "$QA_EVIDENCE/engine.jsonl" \
  "$QA_EVIDENCE/receipts.json" "$QA_EVIDENCE/engine-evidence-check.json" || suite_exit=1
exit "$suite_exit"
