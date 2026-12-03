"""Read the disposable workspace's release health without reading app credentials."""
import json
import sys
import urllib.error
import urllib.request
from pathlib import Path

profile, evidence = map(Path, sys.argv[1:3])
version = sys.argv[3]
native = json.loads((evidence.parent / "local-workspace-onboarding.json").read_text())["cases"][0]
transition_path = evidence.parent / "cockpit-transition-observation.json"
try:
    transition = json.loads(transition_path.read_text())
except (OSError, ValueError):
    transition = {"status": "not_observed", "reason": "separate native Cockpit window observation did not produce a receipt"}
result = {"native_status": native["status"], "native_observation": native["actual"],
          "cockpit_transition": transition,
          "readiness": {"status": "not_observed"},
          "backup_restore": {"status": "not_executed"}}
state = profile / "local/default/local-engine.json"
if state.is_file():
    local = json.loads(state.read_text())
    port = local.get("port")
    if type(port) is int and 0 < port <= 65535:
        try:
            opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
            with opener.open(f"http://127.0.0.1:{port}/ready", timeout=10) as response:
                health = json.load(response)
                result["readiness"] = {"http": response.status, "status": health.get("status"),
                                       "version": health.get("version"), "checks": health.get("checks")}
        except (OSError, ValueError) as error:
            result["readiness"] = {"status": "request_failed", "error_type": type(error).__name__}
else:
    result["readiness"]["reason"] = "No engine state created under the disposable profile"
verified = (result["readiness"].get("http") == 200
            and result["readiness"].get("status") == "ready"
            and result["readiness"].get("version") == version)
result["status"] = "passed" if (
    native["status"] == "passed" and verified and transition.get("status") == "passed"
) else "inconclusive"
result["backup_restore"]["reason"] = (
    "No supported fixture write, approval and independent authenticated readback session was established"
    if result["status"] == "passed"
    else "Disposable local workspace onboarding, independent readiness, and a separate Cockpit-window/profile-handoff observation must all verify")
evidence.write_text(json.dumps(result, indent=2) + "\n")
