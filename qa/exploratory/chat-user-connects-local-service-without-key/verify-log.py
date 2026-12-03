"""Use the shared in-window route/status check. An unverified deviation is inconclusive too."""
import json
import runpy
import sys
from pathlib import Path

shared = runpy.run_path(str(Path(__file__).resolve().parents[2] / "lib/verify-log.py"))
source, output = map(Path, sys.argv[1:])
receipt, events = shared["check"](source.read_text(errors="replace").splitlines(),
                                  json.loads((output / "attempt.json").read_text()))
for attempt in receipt["attempts"]:
    attempt["status"] = receipt["status"]
(output / "engine.jsonl").write_text("".join(json.dumps(event) + "\n" for event in events))
(output / "result.json").write_text(json.dumps(receipt, indent=2) + "\n")
print(json.dumps({"verdict": receipt["status"], "missing": receipt["engine_log_missing"],
                  "unexpected": len(receipt["engine_log_unexpected"])}))
