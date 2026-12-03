#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${QA_RUNTIME:?}" "${QA_RELEASE_TAG:?}"
harness=$1
source_name=$harness
mode=connect
case "$harness" in
  native-actions) result=native-actions.json ;;
  return-via-link) result=native-link.json ;;
  invite-journeys) result=invite-journeys.json; source_name=connect-journeys; mode=invite ;;
  connect-journeys) result=connect-journeys.json ;;
  navigation-lifecycle) result=navigation-lifecycle.json ;;
  *) exit 2 ;;
esac
apps=("$QA_RUNTIME"/*.app)
[[ ${#apps[@]} == 1 && -d "${apps[0]}" ]]
app=${apps[0]}
executable=$(/usr/libexec/PlistBuddy -c 'Print CFBundleExecutable' "$app/Contents/Info.plist")
private="$QA_RUNTIME/native-$harness"
mkdir -p "$private" "$QA_RUNTIME/evidence"
bash qa/desktop/compile-swift-driver.sh "qa/desktop/$source_name.swift" "$private/harness"
if [[ "$source_name" == connect-journeys ]]; then
  "$private/harness" --check-normalization qa/desktop/native-label-normalization.json
fi
"$app/Contents/MacOS/$executable" --user-data-dir="$private/profile" > "$private/console" 2>&1 &
pid=$!
cleanup() {
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  python3 qa/evidence.py cli < "$private/console" > "$QA_RUNTIME/evidence/$harness-console.log"
}
trap cleanup EXIT
if [[ "$source_name" == connect-journeys ]]; then
  "$private/harness" "$pid" "$QA_RUNTIME/evidence" "$mode"
elif [[ "$source_name" == navigation-lifecycle ]]; then
  "$private/harness" "$pid" "$app/Contents/MacOS/$executable" "$private/profile" "$QA_RUNTIME/evidence/$result"
else
  "$private/harness" "$pid" "$QA_RUNTIME/evidence"
fi
python3 - "$harness" "$QA_RUNTIME/evidence/$result" <<'PY'
import json, os, subprocess, sys
from pathlib import Path
harness, path = sys.argv[1], Path(sys.argv[2])
cases = json.loads(path.read_text())["cases"]
if not cases:
    raise ValueError("native harness returned zero observations")
failed = False
summary = [f"### {harness}", "", "| Observation | Result |", "|---|---|"]
for case in cases:
    status = case["status"]
    summary.append(f"| {case['id']} | {status} |")
    if case["id"].startswith("screenshot-"):
        continue  # Capture diagnostics stay in the artifact and job summary.
    if status == "blocked":
        status = "inconclusive"
    actual = case["actual"]
    subprocess.run([sys.executable, "qa/spec-result.py", "--case", case["id"],
        "--title", case.get("title", case["id"].replace("-", " ")),
        "--step", harness, "--action", case.get("action", case["expected"]),
        "--expected", case["expected"], "--actual", actual if isinstance(actual, str) else json.dumps(actual),
        "--status", status, "--evidence", path.name], check=True)
    print(case["id"], status)
    failed |= status == "failed"
if os.environ.get("GITHUB_STEP_SUMMARY"):
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as stream:
        stream.write("\n".join(summary) + "\n\n")
sys.exit(1 if failed else 0)
PY
