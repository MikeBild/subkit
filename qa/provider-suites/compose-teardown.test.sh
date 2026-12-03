#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
mkdir -p "$scratch/bin"
cat >"$scratch/bin/docker" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
if [[ "$1" == compose ]]; then
  exit 0
fi
case "$1" in
  ps) printf '%s\n' c1 ;;
  volume)
    if [[ "${QA_PROVIDER_MOCK_FAIL_VOLUME:-}" == 1 ]]; then exit 73; fi
    ;;
  network) printf '%s\n' n1 ;;
  *) exit 64 ;;
esac
MOCK
chmod 700 "$scratch/bin/docker"
PATH="$scratch/bin:$PATH"
source "$root/qa/provider-suites/compose-teardown.sh"
compose=(docker compose -p qa-provider-helper-test -f "$scratch/compose.yml")
qa_provider_compose_teardown qa-provider-helper-test "$scratch/ok.json" "${compose[@]}"
[[ "$QA_PROVIDER_CLEANUP_VERIFIED" == true ]]
[[ "$QA_PROVIDER_REMAINING_CONTAINERS" == 1 ]]
[[ "$QA_PROVIDER_REMAINING_VOLUMES" == 0 ]]
[[ "$QA_PROVIDER_REMAINING_NETWORKS" == 1 ]]
[[ "$QA_PROVIDER_REMAINING_RESOURCES" == 2 ]]
QA_PROVIDER_MOCK_FAIL_VOLUME=1 qa_provider_compose_teardown qa-provider-helper-test "$scratch/failing-list.json" "${compose[@]}"
[[ "$QA_PROVIDER_CLEANUP_VERIFIED" == false ]]
[[ "$QA_PROVIDER_REMAINING_CONTAINERS" == 1 ]]
[[ "$QA_PROVIDER_REMAINING_VOLUMES" == null ]]
[[ "$QA_PROVIDER_REMAINING_NETWORKS" == 1 ]]
[[ "$QA_PROVIDER_REMAINING_RESOURCES" == null ]]
python3 - "$scratch/failing-list.json" <<'PY'
import json, sys
row = json.load(open(sys.argv[1]))
assert row["cleanup_verified"] is False
assert row["remaining"]["volumes"] is None
assert row["listing_errors"] == ["volumes"]
assert row["remaining_project_resources"] is None
PY
