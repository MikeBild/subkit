#!/usr/bin/env python3
"""Run the existing signed native stages as one opt-in macOS job."""

import argparse
import json
import os
import platform
import signal
import subprocess
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PLAN = ROOT / "qa/desktop/reviewed-batch.v1.json"


def utc_now():
    return datetime.now(timezone.utc).isoformat()


def load_plan():
    plan = json.loads(PLAN.read_text())
    ids = [stage["id"] for stage in plan["stages"]]
    if len(ids) != len(set(ids)) or not ids:
        raise ValueError("Native preparation stages must have unique IDs")
    settings = json.loads((PLAN.parent / "settings-user-cases.v1.json").read_text())
    if settings["status"] != "prepared_not_executed":
        raise ValueError("Re-review Settings ownership before changing batch scope")
    if {case["id"] for case in settings["cases"]} != set(plan["settings_case_ids"]):
        raise ValueError("Re-review changed Settings cases before running the batch")
    for stage in plan["stages"]:
        if not (ROOT / stage["command"][0]).is_file():
            raise ValueError(f"Missing existing command for {stage['id']}")
    if sum(stage["timeout_seconds"] for stage in plan["stages"]) > 960:
        raise ValueError("Stages exceed the existing 18-minute native job budget")
    return plan


def run(plan):
    if platform.system() != "Darwin" or platform.machine() != "arm64":
        raise SystemExit("The native batch requires an arm64 macOS runner")
    if os.environ.get("QA_NATIVE_BATCH_REVIEWED") != "true":
        raise SystemExit("The existing manual workflow requires explicit batch review approval")
    runtime = Path(os.environ["QA_RUNTIME"]).resolve()
    evidence = runtime / "evidence"
    release = json.loads((evidence / "release.json").read_text())
    if (release["tag"] != os.environ["QA_RELEASE_TAG"]
            or release["version"] != os.environ["QA_VERSION"]):
        raise SystemExit("Release provenance does not match the exact resolved tag")
    receipt_path = evidence / "native-reviewed-batch.json"
    if receipt_path.exists() or (evidence / "desktop-launch.log").exists():
        raise SystemExit("Use a fresh runtime for each native batch")
    receipt = {"schema_version": 1, "release": release["tag"], "release_id": release["release_id"],
               "started": utc_now(), "stages": [], "deferred": plan["deferred"]}

    def record():
        temporary = receipt_path.with_suffix(".tmp")
        temporary.write_text(json.dumps(receipt, indent=2) + "\n")
        temporary.replace(receipt_path)

    record()
    for stage in plan["stages"]:
        result = {"id": stage["id"], "started": utc_now()}
        verified_startup = (evidence / "desktop-launch.log").is_file()
        app_count = len(list(runtime.glob("*.app/Contents/Info.plist")))
        if stage.get("requires_app") and (not verified_startup or app_count != 1):
            result.update(status="not_run", reason="signed app installation unavailable")
        else:
            try:
                # bash is explicit so the same checkout works regardless of executable bits.
                with subprocess.Popen(["bash", *stage["command"]], cwd=ROOT,
                                      start_new_session=True,
                                      env={**os.environ, "QA_NATIVE_STAGE": stage["id"]}) as process:
                    try:
                        code = process.wait(timeout=stage["timeout_seconds"])
                    except BaseException:
                        try:
                            os.killpg(process.pid, signal.SIGKILL)
                        except ProcessLookupError:
                            pass
                        process.wait()
                        raise
                driver_errors = sorted(evidence.glob(f'swift-driver-{stage["id"]}-*.json'))
                if driver_errors:
                    result.update(status="harness_error", exit_code=code,
                                  driver_errors=[path.name for path in driver_errors])
                else:
                    result.update(status="returned", exit_code=code)
            except subprocess.TimeoutExpired:
                result.update(status="inconclusive", reason="stage timed out; stage process group shut down")
        result.update(finished=utc_now(), evidence=[
            name for name in stage["evidence"] if (evidence / name).is_file()
        ])
        receipt["stages"].append(result)
        record()
        if result["status"] == "inconclusive":
            # A timeout can interrupt a stage before its restore/cleanup completes.
            # Do not reuse the GUI session after an interrupted cleanup.
            break
    completed = {item["id"] for item in receipt["stages"]}
    for stage in plan["stages"]:
        if stage["id"] not in completed:
            receipt["stages"].append({"id": stage["id"], "status": "not_run",
                                      "reason": "previous stage timed out"})
    receipt["finished"] = utc_now()
    record()
    return int(any(item.get("exit_code", 0) != 0 or item["status"] != "returned"
                   for item in receipt["stages"]))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run", action="store_true", help="execute only on the reviewed macOS job")
    args = parser.parse_args()
    plan = load_plan()
    if args.run:
        raise SystemExit(run(plan))
    print(json.dumps(plan, indent=2))


if __name__ == "__main__":
    main()
