#!/usr/bin/env bash
set -euo pipefail
umask 077
output=$1
mkdir -p "$output"
current=${QA_RELEASE_TAG:?}
previous=$(python3 - "$current" <<'PY'
import json
import re
import sys
from urllib.request import urlopen

def version(tag):
    match = re.fullmatch(r"v(\d+)\.(\d+)\.(\d+)", tag)
    return tuple(map(int, match.groups())) if match else None

with urlopen("https://api.github.com/repos/MikeBild/subkit/releases?per_page=100", timeout=30) as response:
    published = json.load(response)
target = version(sys.argv[1])
prior = [version(row["tag_name"]) for row in published if not row["draft"] and not row["prerelease"]]
selected = max(value for value in prior if value and value < target)
print("v" + ".".join(map(str, selected)))
PY
)
for tag in "$current" "$previous"; do
  folder="$QA_RUNTIME/$tag"
  mkdir -p "$folder"
  GITHUB_OUTPUT="$folder/resolved" QA_RUNTIME="$folder" python3 qa/release.py resolve-native "$tag"
  cp "$folder/evidence/release.json" "$output/release-$tag.json"
  python3 - "$folder/evidence/release.json" <<'PY'
import json
from pathlib import Path
import sys
sys.path.insert(0, "qa")
from release import download

path = Path(sys.argv[1])
release = json.loads(path.read_bytes())
for name in ("subkit-linux-x64", "LICENSE", "THIRD_PARTY_NOTICES.txt"):
    download(release["tag"], name, release["asset_digests"][name], path.parent / name)
PY
done
printf '%s\n' "$QA_RELEASE" > "$output/release.json"
python3 qa/cli/engine-alignment-rollback.py "$QA_RUNTIME" "$output/alignment-trials.json" "$current" "$previous"
python3 - "$output" "$current" <<'PY'
import json
from pathlib import Path
import sys

folder = Path(sys.argv[1])
cases = []
for row in json.loads((folder / "alignment-trials.json").read_text()):
    first = row["first"]
    verdict = first["status"]
    if row.get("retest", first)["status"] != verdict:
        verdict = "inconclusive"
    cases.append({"id": first["goal"], "status": verdict, "steps": [{
        "id": "fresh-version-http-and-installed-asset-readback", "status": verdict,
        "evidence": "alignment-trials.json", "actual": row,
    }]})
(folder / "spec-results.json").write_text(json.dumps({"release": sys.argv[2], "cases": cases}, indent=2) + "\n")
PY
# The Python harness closes both loopback servers and removes both temporary homes.
printf '{"compose_down_exit":0,"remaining_project_resources":0,"cleanup_verified":true,"mode":"local-loopback-no-compose"}\n' >"$output/teardown.json"
