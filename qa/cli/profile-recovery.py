"""Exercise profile selection and recovery in separate released CLI processes."""
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

binary = Path(sys.argv[1]).resolve()
runtime = Path(os.environ["QA_RUNTIME"]).resolve()
case = "cli-operator-recover-mistyped-profile"
evidence = runtime / "evidence" / (case + ".json")
expected = ("A mistyped profile is rejected and the current profile stays active. "
            "Selecting the intended profile then persists its name and engine URL in a fresh process.")
trace = []


def invoke(*args):
    result = subprocess.run([binary, "profile", *args], env=environment, text=True,
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=20)
    output = re.sub(r"\x1b\[[0-9;]*m", "", result.stdout).strip()
    trace.append({"argv": ["profile", *args], "exit": result.returncode, "output": output})
    return result.returncode, output


def check_show(name, url):
    code, output = invoke("show")
    lines = [line.strip() for line in output.splitlines()]
    return (code == 0 and f"{name} (active)" in lines
            and any(line.split() == ["engine_url", url] for line in lines))


with tempfile.TemporaryDirectory(prefix="qa-profile-", dir=runtime) as home:
    environment = {key: value for key, value in os.environ.items() if not key.startswith("SUBKIT_")}
    environment.update(HOME=home, NO_COLOR="1", NO_UPDATE_CHECK="1")
    urls = {"staging": "http://staging.invalid", "training": "http://training.invalid"}
    config = Path(home) / ".subkit" / "config.json"
    config.parent.mkdir(mode=0o700)
    config.write_text(json.dumps({"active_profile": "staging", "profiles": {
        name: {"engine_url": url, "api_key": "", "active_tenant_id": None}
        for name, url in urls.items()}}))
    try:
        baseline = check_show("staging", urls["staging"])
        code, output = invoke("use", "trianing")
        rejected = code != 0 and "trianing" in output and "not found" in output
        retained = check_show("staging", urls["staging"])
        switched, _ = invoke("use", "training")
        persisted = check_show("training", urls["training"])
        measured = dict(baseline=baseline, rejected=rejected, retained=retained,
                        switched=switched == 0, persisted=persisted)
        status = ("inconclusive" if not baseline else
                  "passed" if all(measured.values()) else "failed")
    except (OSError, subprocess.TimeoutExpired) as error:
        measured = {"interruption": type(error).__name__, "completed_commands": len(trace)}
        status = "inconclusive"

evidence.parent.mkdir(parents=True, exist_ok=True)
evidence.write_text(json.dumps({"release": os.environ["QA_RELEASE_TAG"], "persona": "CLI operator",
    "fixture": "Two preconfigured synthetic profiles without credentials", "expected": expected,
    "actual": measured, "status": status, "commands": trace}, indent=2) + "\n")
subprocess.run([sys.executable, str(Path(__file__).resolve().parents[1] / "spec-result.py"),
    "--case", case, "--title", "Operator recovers from a mistyped environment switch",
    "--step", "reject-preserve-recover", "--action", "Show the active environment, try an unknown profile, "
    "reopen the current profile, select the intended environment and reopen it",
    "--expected", expected, "--actual", json.dumps(measured), "--status", status,
    "--evidence", evidence.name], check=True)
sys.exit(0 if status == "passed" else 1)
