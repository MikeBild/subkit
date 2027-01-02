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
    announced = bool(re.search(r"synthetic-b\W+is now active", message, re.I))
    expected_controls = [
        ("add synthetic-a", first, 0),
        ("use synthetic-a", selected, 0),
        ("selection after use synthetic-a", before, "synthetic-a"),
        ("add synthetic-b", second, 0),
        ("selection after add synthetic-b", after in ("synthetic-a", "synthetic-b"), True),
    ]
    stopped_at = next((f"{step}: {actual!r} instead of {wanted!r}"
                       for step, actual, wanted in expected_controls if actual != wanted), None)
    controls = stopped_at is None
    explicit_use = (switched == restored == 0 and final == "synthetic-b" and recovered == "synthetic-a")
    status = ("inconclusive" if not controls
              else "passed" if explicit_use and announced == (after == "synthetic-b") else "failed")

summary = {"before": before, "after_add": after, "after_use": final, "restored": recovered,
           "advertised_explicit_use": advertised, "announced_as_active": announced,
           "explicit_use_switches": explicit_use, "controls_passed": controls, "stopped_at": stopped_at}
(output / "profile-add.json").write_text(json.dumps({"summary": summary, "commands": trace}, indent=2) + "\n")
emit(case, "fresh-active-selection-before-and-after-add", "Adding a profile makes it active and the CLI says so; an explicit use switches back.",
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
