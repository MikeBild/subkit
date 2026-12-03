"""Observe active-profile selection using fresh invocations of the released CLI."""
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

binary, output = map(Path, sys.argv[1:])
case = "cli-add-profile-preserves-active-selection-until-use"
trace = []


def emit(id_, step, expected, actual, status, evidence):
    subprocess.run(
        [sys.executable, "qa/spec-result.py", "--case", id_, "--title", expected,
         "--step", step, "--action", expected, "--expected", expected,
         "--actual", json.dumps(actual), "--status", status, "--evidence", evidence],
        check=True,
    )


with tempfile.TemporaryDirectory(prefix="profile-add-", dir=os.environ["QA_RUNTIME"]) as home:
    environment = {"HOME": home, "PATH": os.defpath, "NO_COLOR": "1", "NO_UPDATE_CHECK": "1"}

    def run(*args):
        outcome = subprocess.run([binary, "profile", *args], env=environment, text=True,
                                 stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=20)
        text = re.sub(r"\x1b\[[0-?]*[ -/]*[@-~]", "", outcome.stdout).strip()
        trace.append({"action": args[0], "exit": outcome.returncode, "output": text})
        return outcome.returncode, text

    def active():
        code, text = run("show")
        known = [name for name in ("synthetic-a", "synthetic-b") if f"{name} (active)" in text.splitlines()]
        return known[0] if code == 0 and len(known) == 1 else None

    def add(name, port):
        return run("add", "--name", name, "--engine-url", f"http://127.0.0.1:{port}",
                   "--api-key", "synthetic-placeholder")

    first, _ = add("synthetic-a", 38101)
    selected, _ = run("use", "synthetic-a")
    before = active()
    second, message = add("synthetic-b", 38102)
    after = active()
    switched, _ = run("use", "synthetic-b")
    final = active()
    restored, _ = run("use", "synthetic-a")
    recovered = active()
    advertised = bool(re.search(r"profile use synthetic-b.*to activate", message, re.I))
    controls = (first == selected == second == switched == restored == 0 and before == recovered == "synthetic-a"
                and final == "synthetic-b")
    status = "inconclusive"
    if controls and after == "synthetic-a":
        status = "passed"
    elif controls and advertised and after == "synthetic-b":
        status = "failed"

summary = {"before": before, "after_add": after, "after_use": final, "restored": recovered,
           "advertised_explicit_use": advertised, "controls_passed": controls}
(output / "profile-add.json").write_text(json.dumps({"summary": summary, "commands": trace}, indent=2) + "\n")
emit(case, "fresh-active-selection-before-and-after-add", "Adding a profile keeps the current selection until explicit use.",
     summary, status, "profile-add.json")

boundary_path = output / "profile-boundaries.json"
if boundary_path.is_file():
    trials = json.loads(boundary_path.read_text())["trials"]
    statuses = {trial["status"] for trial in trials}
    verdict = next(iter(statuses)) if len(statuses) == 1 else "inconclusive"
    emit("cli-retire-saved-engine-profile", "confirm-and-reopen-surviving-profile",
         "Removing one saved profile preserves the other active profile on reopen.",
         trials, verdict, boundary_path.name)

receipt_path = output / "spec-results.json"
receipt = json.loads(receipt_path.read_text())
for row in receipt["cases"]:
    assertion, = row["steps"]
    row["status"] = assertion["status"]
    assertion["actual"] = json.loads(assertion["actual"])
receipt_path.write_text(json.dumps(receipt, indent=2) + "\n")
